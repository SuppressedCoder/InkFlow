// Prints the version of the next release: node next-version.mjs <tag>...
// It is the one in Cargo.toml, or one step after the newest release if that is as new.
import { readFileSync } from 'node:fs';

const parse = (text) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text)?.slice(1).map(Number);
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

const wanted = parse(/^version = "(.*)"$/m.exec(readFileSync('Cargo.toml', 'utf8'))[1]);
const newest = process.argv.slice(2).map(parse).filter(Boolean).sort(compare).at(-1);
const taken = newest && compare(wanted, newest) <= 0;
console.log((taken ? [newest[0], newest[1], newest[2] + 1] : wanted).join('.'));
