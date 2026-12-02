/**
 * plugins/carbonlog-mod can't import files outside its own folder, so it
 * carries a copy of this plugin's calculator. Keep the copy identical.
 */

import { describe, expect, it } from 'bun:test';
import * as fs from 'node:fs';
import * as path from 'node:path';

const source = path.join(import.meta.dir, 'carbonlog-calculator.ts');
const copy = path.join(
    import.meta.dir,
    '..',
    '..',
    'carbonlog-mod',
    'lib',
    'carbonlog-calculator.ts'
);

describe('carbonlog-mod calculator copy', () => {
    it('matches src/carbonlog-calculator.ts (re-copy it after editing the calculator)', () => {
        expect(fs.readFileSync(copy, 'utf-8')).toBe(fs.readFileSync(source, 'utf-8'));
    });
});
