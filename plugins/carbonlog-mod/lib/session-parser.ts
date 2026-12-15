/**
 * Type-only stand-in for carbonlog's src/session-parser.ts.
 *
 * lib/carbonlog-calculator.ts is a verbatim copy of
 * plugins/carbonlog/src/carbonlog-calculator.ts (a mod can't import files
 * outside its own folder). The calculator imports these two types from
 * './session-parser'; the real parser needs Node, which a mod doesn't have,
 * so this file declares just the shapes the calculator reads.
 */

export interface TokenUsageRecord {
    requestId: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    cacheCreationTokens: number;
    cacheReadTokens: number;
    timestamp: Date;
}

export interface SessionUsage {
    records: TokenUsageRecord[];
}
