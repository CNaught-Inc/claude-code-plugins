import type { On, TurnStepResult, TurnUsage } from 'claude-code';
import type { Engine } from 'claude-code/testing';
import { expect, test } from 'claude-code/testing';

import { calculateRecordCarbon } from '../lib/carbonlog-calculator';
import type { CarbonlogTotals } from '../types';

const SESSION_ID = 'session-1';

const STATUS_LINE = {
    plugin: 'carbonlog-mod',
    component: 'StatusLine',
    props: { text: 'my own status', isManaged: false, isWorking: false, maxRows: 5, columns: 200 }
} as const;

const ABOVE_PROMPT = {
    plugin: 'carbonlog-mod',
    component: 'AbovePrompt',
    props: {
        hasSurvey: false,
        isCollapsed: false,
        isWorking: false,
        maxRows: 10,
        bodyColumns: 200,
        scroll: { offset: 0, bodyRows: 9 },
        view: {}
    }
} as const;

function usage(model: string, outputTokens: number): TurnUsage {
    return {
        model,
        input_tokens: 10,
        output_tokens: outputTokens,
        cache_creation_input_tokens: 100,
        cache_read_input_tokens: 1000
    };
}

function stepResult(index: number, u: TurnUsage | null): TurnStepResult {
    return { turnId: 't1', index, answer: '', toolUses: [], stopReason: 'end_turn', usage: u };
}

function grams(model: string, outputTokens: number): number {
    return calculateRecordCarbon({
        requestId: '',
        model,
        inputTokens: 0,
        outputTokens,
        cacheCreationTokens: 0,
        cacheReadTokens: 0,
        timestamp: new Date(0)
    }).co2Grams;
}

/** Stands for the engine: answers the session id and replies to each step with `results` in order. */
function engine(
    on: On,
    results: TurnStepResult[],
    stored: Record<string, unknown> = {}
): Map<string, { value: unknown; version: number }> {
    // A store in memory, versioned as $.store is, that the test can read back.
    const store = new Map(Object.entries(stored).map(([k, value]) => [k, { value, version: 1 }]));
    on('store.get', (_, e) => {
        const held = store.get(e.key);
        return e.isVersioned
            ? { value: held?.value, version: held?.version ?? 0 }
            : { value: held?.value };
    });
    on('store.set', (_, e) => {
        const version = store.get(e.key)?.version ?? 0;
        if (e.ifVersion !== undefined && e.ifVersion !== version) {
            return { value: { isSet: false, version } };
        }
        store.set(e.key, { value: e.value, version: version + 1 });
        return { value: { isSet: true, version: version + 1 } };
    });
    on('clock.now', () => ({ value: 1_700_000_000_000 }));
    // Stands for the engine's own status line: draws the text it is handed.
    on('ui.render', { component: 'StatusLine' }, ($, e) => {
        const { Text } = $.ui.resolve(e);
        return <Text>{e.props.text ?? ''}</Text>;
    });
    on('session.id', () => ({ value: SESSION_ID }));
    on('session.start', (_, e) => ({ cwd: e.cwd }));
    let index = 0;
    // biome-ignore lint/correctness/useYield: a streaming hook must be a generator; this stand-in streams no chunks.
    on('turn.step', async function* (_, e) {
        const result = results[index] ?? stepResult(index, null);
        index += 1;
        return { ...result, turnId: e.turnId, index: e.index };
    });
    return store;
}

function storedTotals(store: Map<string, { value: unknown }>, key: string): CarbonlogTotals {
    return store.get(key)?.value as CarbonlogTotals;
}

async function runStep($: Engine, agentId?: string) {
    const stream = $.turn.step({ turnId: 't1', index: 0, model: 'opus', messageCount: 1, agentId });
    for await (const _ of stream) {
        // Drain the chunks; the result is what the mod recorded from.
    }
}

test('counts each request, subagents included, and keeps the user status line', async ($, on) => {
    const store = engine(on, [
        stepResult(0, usage('claude-opus-4-6', 500)),
        stepResult(1, usage('claude-haiku-4-5-20251001', 200)),
        stepResult(2, null)
    ]);

    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
    await runStep($);
    await runStep($, 'agent-a1');
    await runStep($); // a step with no usage counts nothing

    const session = storedTotals(store, `session:${SESSION_ID}`);
    expect(session.requests).toBe(2);
    expect(session.subagentRequests).toBe(1);
    expect(session.outputTokens).toBe(700);
    expect(session.cacheReadTokens).toBe(2000);
    const expected = grams('claude-opus-4-6', 500) + grams('claude-haiku-4-5-20251001', 200);
    expect(Math.abs(session.co2Grams - expected)).toBeLessThan(1e-9);

    const allTime = storedTotals(store, 'allTime');
    expect(allTime.requests).toBe(2);

    const ui = await $.ui.mount({ ...STATUS_LINE, surface: 'terminal' });
    const line = await ui.find({ type: 'Text', text: /Climate Impact/ });
    expect(line?.text).toMatch(
        /^my own status \| Climate Impact: CO₂ .+ this session \| CO₂ .+ all-time$/
    );
    await ui.unmount();
});

test('shows above the prompt off the terminal, and not on it', async ($, on) => {
    engine(on, [stepResult(0, usage('claude-sonnet-4-6', 1000))]);

    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true });
    await runStep($);

    for (const surface of ['desktop', 'vscode', 'mobile'] as const) {
        const ui = await $.ui.mount({ ...ABOVE_PROMPT, surface });
        expect((await ui.find({ type: 'Text', text: /Climate Impact/ }))?.text).toMatch(
            /this session/
        );
        await ui.unmount();
    }

    const terminal = await $.ui.mount({ ...ABOVE_PROMPT, surface: 'terminal' });
    expect(await terminal.find({ type: 'Text', text: /Climate Impact/ })).toBeUndefined();
    await terminal.unmount();
});

test('a resumed session continues from its stored totals', async ($, on) => {
    const store = engine(on, [stepResult(0, usage('claude-opus-4-6', 100))], {
        [`session:${SESSION_ID}`]: {
            sessionId: SESSION_ID,
            co2Grams: 5,
            energyWh: 16,
            requests: 3,
            subagentRequests: 0,
            inputTokens: 0,
            outputTokens: 900,
            cacheCreationTokens: 0,
            cacheReadTokens: 0
        }
    });

    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
    await runStep($);

    const session = storedTotals(store, `session:${SESSION_ID}`);
    expect(session.requests).toBe(4);
    expect(session.outputTokens).toBe(1000);
});

test('draws nothing before anything is counted', async ($, on) => {
    engine(on, []);

    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true });

    const ui = await $.ui.mount({ ...ABOVE_PROMPT, surface: 'desktop' });
    expect(await ui.find({ type: 'Text', text: /Climate Impact/ })).toBeUndefined();
    await ui.unmount();
});
