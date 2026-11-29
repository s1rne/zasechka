# Zasechka

Video recording with a provable date. Record a video on your phone, and years later anyone can check that you said it at that time and that the recording has not changed since.

**Open:** https://s1rne.github.io/zasechka/

[Русский](README.md)

<p>
  <img src="docs/screens/intro.png" width="250" alt="Intro">
  <img src="docs/screens/record.png" width="250" alt="Recording">
  <img src="docs/screens/check.png" width="250" alt="Verification">
</p>

## How it works

1. You open the site and create a key of 13 words. You write the words down on paper. The phone does not store them. The words come from the Russian word list of the Monero project, so the interface is bilingual but the key words are Russian.
2. Before recording, Zasechka shows four code words taken from the latest Bitcoin block. You read them aloud at the start of the video.
3. The video is encrypted while you record. Its fingerprint (SHA-256) goes to the public [OpenTimestamps](https://opentimestamps.org) servers, and within a few hours it is included in the Bitcoin blockchain.
4. You keep the encrypted file wherever you like: in cloud storage, in Telegram "Saved Messages", on a USB stick.
5. When you need it, you open the file with your words and give the verifier a package: the video, the timestamp and instructions. The verifier checks it on the site or with the official OpenTimestamps client.

## What verification proves

| | |
|---|---|
| **Not later than** | The video fingerprint is in a Bitcoin block. The block appeared at a known time and cannot be changed afterwards. |
| **Not earlier than** | The code words come from the hash of a block that did not exist before that moment. |
| **Unchanged** | Changing a single frame changes the fingerprint, and verification will show it. |

The gap between the lower and upper bound is usually 1–6 hours.

Verification does not prove that the words are sincere or were said without pressure.

## Why this is safer than a cloud service

- **No server.** The site is static files. There are no accounts, no database, no analytics and no ads.
- **The phone does not hold the key.** The device stores only the public key (the "lock"). It can encrypt a new recording but cannot open an old one. A seized phone gives no access to recordings, even under forensic analysis.
- **The unencrypted video is not stored anywhere.** The browser delivers the recording in one-second chunks. Each chunk is hashed, encrypted and written at once, and the original chunk is discarded.
- **Only the fingerprint goes online,** mixed with a random number. It cannot be used to recover the video or to link it to you.
- **Works without the site.** Zasechka installed on the home screen works offline. If the site disappears completely, the standard [age](https://age-encryption.org) tool opens the files, and the official OpenTimestamps client verifies the timestamps (see below).

What your internet provider sees: requests to the OpenTimestamps servers (`*.opentimestamps.org`, `*.eternitywall.com`) and to block explorers (`mempool.space`, `blockstream.info`). It does not see the content.

## Open a recording without the site

You need Python 3 and [age](https://age-encryption.org).

```sh
python3 tools/zasechka.py key > key.txt      # type the 13 words and press Enter
age -d -i key.txt zasechka-2027-03-12-1402.age | python3 tools/zasechka.py split
pip install opentimestamps-client
ots verify zasechka-2027-03-12-1402.mp4.ots
rm key.txt
```

The file format is described in [docs/FORMAT.md](docs/FORMAT.md).

## Check that the site has not been replaced

Zasechka settings show the build fingerprint. The browser computes it from the files it actually loaded. The same fingerprint is printed during the build and published in every [release](../../releases) together with the `SHA256SUMS` list. You can reproduce the build from source:

```sh
git checkout v1.0.0
npm ci
npm run build    # last line: build fingerprint ...
```

## Development

```sh
npm ci
npm run dev           # http://localhost:5173
npm test              # encryption, format, timestamps (compatibility checks with age and python)
npm run test:network  # real OpenTimestamps servers and Bitcoin blocks
npm run e2e           # full flow in the browser with a fake camera
```

Code: TypeScript without frameworks, cryptography from the [@noble](https://paulmillr.com/noble/) libraries (independently audited). Encryption uses the age v1 format, timestamps use the OpenTimestamps format. Both are compatible with the reference tools, and the tests check this.

```
src/core/      encryption, timestamps, key from words, verification (no DOM)
src/screens/   screens
src/recorder.ts recording and on-the-fly encryption
src/sw.js      offline mode
tools/         opening recordings without the site
```

## Support

Zasechka is free. If you want to support its development, you can send the author any amount: https://yoomoney.ru/to/4100118164674436

## License

© 2026 s1rne. Licensed under [CC BY-NC-SA 4.0](LICENSE): attribution, non-commercial, share-alike.

- You may use, copy, host, study and modify it for free.
- You may not use it commercially: no selling, no paid products or services built on it, no ads.
- Any modified version must be released under the same license. You cannot close the code or ship a changed version without its source.
- Credit the author and link to this repository.

The Russian word list comes from the Monero project (BSD-3-Clause), see [LICENSES](LICENSES).
