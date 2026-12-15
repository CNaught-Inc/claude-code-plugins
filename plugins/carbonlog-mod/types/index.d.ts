/** Running totals of carbon and tokens, as the mod keeps them. */
export type CarbonlogTotals = {
    co2Grams: number;
    energyWh: number;
    /** Model requests counted (main loop and subagents). */
    requests: number;
    /** Of `requests`, those made in a subagent's loop. */
    subagentRequests: number;
    inputTokens: number;
    outputTokens: number;
    cacheCreationTokens: number;
    cacheReadTokens: number;
};

/** This session's totals, tagged with the session they belong to. */
export type CarbonlogSession = CarbonlogTotals & { sessionId: string | null };

/** Totals across every session this mod has seen on this machine. */
export type CarbonlogAllTime = CarbonlogTotals & {
    /** When the mod first counted a request, in `$.clock.now()` ms. */
    since: number | null;
};

declare module 'claude-code' {
    interface PluginState {
        'carbonlog-mod': {
            session: Shaped<CarbonlogSession>;
            allTime: Shaped<CarbonlogAllTime>;
        };
    }
}
