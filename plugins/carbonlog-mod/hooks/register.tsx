/**
 * carbonlog-mod: carbonlog's live tracking as a Claude Code mod (prototype).
 *
 * Instead of re-parsing transcript files after each response, it reads the
 * usage the API reports on every model request (`turn.step`), main loop and
 * subagents alike, and runs it through carbonlog's own calculator.
 *
 * Where it shows:
 * - terminal: appended to the status line, after whatever the user's own
 *   status line command prints (the `StatusLine` component is terminal-only);
 * - desktop, VS Code, mobile: a row in the band above the prompt.
 *
 * Totals are kept in `$.state` (for drawing) and `$.store` (across sessions):
 * `session:<id>` per session, so a resumed session picks up where it was, and
 * `allTime` for everything this mod has counted on this machine.
 */

import type { EngineInterface, Register, TurnUsage } from 'claude-code';
import { atom, read, update } from 'claude-code';

import { calculateRecordCarbon } from '../lib/carbonlog-calculator';
import type { CarbonlogAllTime, CarbonlogSession, CarbonlogTotals } from '../types';

const ALL_TIME_KEY = 'allTime';
const sessionKey = (id: string) => `session:${id}`;

const ZERO: CarbonlogTotals = {
    co2Grams: 0,
    energyWh: 0,
    requests: 0,
    subagentRequests: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationTokens: 0,
    cacheReadTokens: 0
};

// Bump a shape tag when the stored value's fields change: a reload then reads
// what the earlier code wrote as absent instead of misreading it.
const sessionTotals = atom(
    { plugin: 'carbonlog-mod', key: 'session' } as const,
    { ...ZERO, sessionId: null },
    { shape: 'session-1' }
);
const allTimeTotals = atom(
    { plugin: 'carbonlog-mod', key: 'allTime' } as const,
    { ...ZERO, since: null },
    { shape: 'all-time-1' }
);

type $ = EngineInterface;

export function addTotals<T extends CarbonlogTotals>(base: T, delta: CarbonlogTotals): T {
    return {
        ...base,
        co2Grams: base.co2Grams + delta.co2Grams,
        energyWh: base.energyWh + delta.energyWh,
        requests: base.requests + delta.requests,
        subagentRequests: base.subagentRequests + delta.subagentRequests,
        inputTokens: base.inputTokens + delta.inputTokens,
        outputTokens: base.outputTokens + delta.outputTokens,
        cacheCreationTokens: base.cacheCreationTokens + delta.cacheCreationTokens,
        cacheReadTokens: base.cacheReadTokens + delta.cacheReadTokens
    };
}

/** One model request's usage as carbonlog totals, through the shared calculator. */
export function totalsForRequest(usage: TurnUsage, isSubagent: boolean): CarbonlogTotals {
    const carbon = calculateRecordCarbon({
        requestId: '',
        model: usage.model,
        inputTokens: usage.input_tokens,
        outputTokens: usage.output_tokens,
        cacheCreationTokens: usage.cache_creation_input_tokens,
        cacheReadTokens: usage.cache_read_input_tokens,
        timestamp: new Date(0)
    });

    return {
        co2Grams: carbon.co2Grams,
        energyWh: carbon.energy.energyWh,
        requests: 1,
        subagentRequests: isSubagent ? 1 : 0,
        inputTokens: usage.input_tokens,
        outputTokens: usage.output_tokens,
        cacheCreationTokens: usage.cache_creation_input_tokens,
        cacheReadTokens: usage.cache_read_input_tokens
    };
}

/** Same thresholds as carbonlog's statusline: kg/kWh with two decimals. */
function formatCo2(grams: number): string {
    if (grams < 1000) return `${grams < 0.1 && grams > 0 ? '<0.1' : grams.toFixed(1)}g`;
    return `${(grams / 1000).toFixed(2)}kg`;
}

function formatEnergy(wh: number): string {
    if (wh < 1000) return `${wh < 0.1 && wh > 0 ? '<0.1' : wh.toFixed(1)}Wh`;
    return `${(wh / 1000).toFixed(2)}kWh`;
}

export function summaryText(session: CarbonlogTotals, allTime: CarbonlogTotals): string | null {
    if (session.requests === 0 && allTime.requests === 0) return null;
    const here = `CO₂ ${formatCo2(session.co2Grams)} · ${formatEnergy(session.energyWh)} this session`;
    const all = `CO₂ ${formatCo2(allTime.co2Grams)} · ${formatEnergy(allTime.energyWh)} all-time`;

    return `Climate Impact: ${here} | ${all}`;
}

/** Loads this session's stored totals into state (a resume, or a new id after /clear). */
async function loadSession($: $, sessionId: string): Promise<CarbonlogSession> {
    const stored = (await $.store.get(sessionKey(sessionId))) as CarbonlogSession | undefined;
    const loaded: CarbonlogSession = { ...ZERO, ...stored, sessionId };
    await update($, sessionTotals, () => loaded);

    return loaded;
}

async function loadAllTime($: $): Promise<void> {
    const stored = (await $.store.get(ALL_TIME_KEY)) as CarbonlogAllTime | undefined;
    await update($, allTimeTotals, () => ({ ...ZERO, since: null, ...stored }));
}

/**
 * Adds `delta` to the all-time totals in the store. Other sessions on the
 * machine write the same key, so it's a compare-and-set loop on its version.
 */
async function addToAllTime($: $, delta: CarbonlogTotals): Promise<void> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
        const held = (await $.store.get(ALL_TIME_KEY, { isVersioned: true })) as {
            value: CarbonlogAllTime | undefined;
            version: number;
        };
        const base: CarbonlogAllTime = { ...ZERO, since: null, ...held.value };
        const next = addTotals(base, delta);
        if (next.since === null) next.since = await $.clock.now();

        const { isSet } = await $.store.set(ALL_TIME_KEY, next, { ifVersion: held.version });
        if (isSet) {
            await update($, allTimeTotals, () => next);
            return;
        }
    }
}

async function track($: $, usage: TurnUsage, isSubagent: boolean): Promise<void> {
    const delta = totalsForRequest(usage, isSubagent);
    const sessionId = await $.session.id();

    let current = await read($, sessionTotals);
    if (current.sessionId !== sessionId) current = await loadSession($, sessionId);

    const next = addTotals(current, delta);
    await update($, sessionTotals, () => next);
    await $.store.set(sessionKey(sessionId), next);
    await addToAllTime($, delta);
}

export const register: Register = (on) => {
    // Steps finish out of order when subagents run in parallel; one queue per
    // copy of the module keeps the read-modify-writes from interleaving.
    let queue: Promise<void> = Promise.resolve();

    on('session.start', async ($, e, next) => {
        const started = await next(e);
        try {
            await loadSession($, await $.session.id());
            await loadAllTime($);
        } catch {
            // Drawing falls back to zeros; the first request loads them again.
        }

        return started;
    });

    // Every model request of every turn, the main loop's and each subagent's.
    on('turn.step', async function* ($, e, next) {
        const result = yield* next(e);

        if (result.usage) {
            const usage = result.usage;
            queue = queue.then(() => track($, usage, e.agentId !== undefined)).catch(() => {});
            await queue;
        }

        return result;
    });

    // Terminal: after the user's own status line, which stays as it was.
    on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
        const line = summaryText(await read($, sessionTotals), await read($, allTimeTotals));
        if (line === null) return next(e);

        const text = e.props.text ? `${e.props.text} | ${line}` : line;

        return next({ ...e, props: { ...e.props, text } });
    });

    // Desktop, VS Code, mobile: no status line there, so a row above the prompt.
    on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
        if (e.surface === 'terminal' || e.props.hasSurvey) return next(e);

        const line = summaryText(await read($, sessionTotals), await read($, allTimeTotals));
        if (line === null) return next(e);

        const { Box, Text } = $.ui.resolve(e);

        return (
            <Box>
                <Text dimColor>{line}</Text>
            </Box>
        );
    });
};
