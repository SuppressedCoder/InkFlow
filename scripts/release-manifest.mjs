// Gathers built packages into one folder with the `latest.json` that installed copies
// read: node release-manifest.mjs <version> <repository> <built> <out>
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const [version, repository, built, out] = process.argv.slice(2);
const files = readdirSync(built, { recursive: true, withFileTypes: true })
	.filter((entry) => entry.isFile())
	.map((entry) => join(entry.parentPath, entry.name));

/** The package each kind of installed copy updates from. */
const UPDATES = {
	'windows-x86_64': /-setup\.exe$/,
	'darwin-aarch64': /\.app\.tar\.gz$/,
	'darwin-x86_64': /\.app\.tar\.gz$/,
	'linux-x86_64': /\.AppImage$/,
	'linux-x86_64-deb': /\.deb$/
};

mkdirSync(out, { recursive: true });
const only = (pattern) => {
	const found = files.filter((file) => pattern.test(file));
	if (found.length !== 1) throw new Error(`Expected one file like ${pattern}, found ${found.length}.`);
	return found[0];
};
const publish = (file) => {
	copyFileSync(file, join(out, basename(file)));
	return basename(file);
};

publish(only(/\.dmg$/));
const platforms = {};
for (const [platform, pattern] of Object.entries(UPDATES)) {
	const file = only(pattern);
	const name = encodeURIComponent(publish(file));
	platforms[platform] = {
		signature: readFileSync(`${file}.sig`, 'utf8').trim(),
		url: `https://github.com/${repository}/releases/download/v${version}/${name}`
	};
}
const manifest = { version, pub_date: new Date().toISOString(), platforms };
writeFileSync(join(out, 'latest.json'), JSON.stringify(manifest, null, '\t'));
