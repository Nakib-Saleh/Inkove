# Space on the iPad

How Inkove can hold a large library without filling the iPad.

**Status (31 December 2026):** steps 1, 2 and 3 are online, after a try on the iPad. Still to check with the real Google Drive: that a file which is taken off the iPad really leaves. See [Trying it](#trying-it).

## The problem

Every device keeps a full copy of everything. On the laptop that is fine. On the iPad (64 GB) it means that Inkove grows with the whole library, whether or not those notes are ever opened there. A few terms of slides, scanned books and pictures can add up to many gigabytes.

In one sentence: **the iPad should always have all your notes, but only the big files you use there.**

A full iPad is a risk too, not only a nuisance. When a device runs short of space, Safari may clear the data of the websites that were not used for the longest time, unless that data is protected ([WebKit](https://webkit.org/blog/14403/updates-to-storage-policy/)).

## What takes the space

Measured with the real app in Chrome on the laptop.

| What | Size |
|---|---|
| A long typed note (a lecture of 3,540 words) | about 0.1 MB |
| A full page of handwriting (1,000 strokes) | about 1 MB |
| A PDF or a picture | as big as the file: a test deck of 24 slides with photos was 12.6 MB, and a scanned book can pass 100 MB |
| The small picture of a slide, for the shelf | about 0.02 MB |

So PDFs and pictures are the main problem, and typed `.md` notes are none. Handwriting is heavier than expected: a notebook of 100 full pages is about 100 MB.

## What is wrong today

### 1. A PDF can stay missing for good (a bug)

If the first transfer of a PDF goes wrong, the other device never asks for it again. I tried three cases: the other device looked while the upload was still running, the download broke off half way, and the direct connection dropped. Each time the PDF was safe in Google Drive, but the other device still did not have it after three more rounds of sync and a restart. The page only says "The PDF for this page is missing from this device."

Big files can't come and go until this is fixed.

### 2. Deleting a PDF probably doesn't give the iPad its space back

PDFs are kept inside the browser's own database. In Safari that is SQLite, whose file doesn't shrink by itself: on the laptop I put 100 MB into one, deleted all of it, and the file stayed at 100 MB. WebKit, which Safari is built on, never asks that file to shrink ([source](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/Modules/indexeddb/server/SQLiteIDBBackingStore.cpp)). New notes use the room again, but the iPad doesn't get it back. A WebKit test browser on the laptop showed the same: 200 MB of files deleted, and the database still took 200 MB.

A PDF kept as a file of its own does give its space back. In Chrome it was free right after deleting, and on the iPad too (step 0).

Safari's own count of the space a website uses only goes up, until the app has been closed for a while. So Inkove has to count its files itself, and can't use that number to show what was freed.

### 3. After about 40 rounds of sync, a device sends the whole library again

Changes go to Drive in small batches. After 40 of them, the device replaces them with a new copy of everything. In a library with 8 full pages, 45 single strokes led to 3.94 MB being sent, and 3.91 MB of that was everything again. The other device then read all of it again. With 500 full pages it would be about 245 MB each time (worked out from this, not measured).

### 4. PDFs of deleted notes stay in Google Drive

"Delete forever" removes a PDF from the device, but nothing removes it from Drive. There it counts towards the 15 GB that a free account shares between Drive, Gmail and Photos.

## The idea

**Notes are always there. Big files come and go.**

- **Always on every device:** folders, names, typed text, handwriting, links, databases, and a small picture of each PDF's first page, so that the shelf looks right.
- **Come and go:** the PDFs and pictures themselves. They come from Drive, or straight from the laptop on the same Wi-Fi.

Half of this works already. A notebook whose PDF is not on the device opens at the right size, with your handwriting, and you can write on it (tried in Chrome). What is missing is a way to get the PDF back, and something better to look at than a grey page.

### How it works for you

**One setting for each device: how much space PDFs and pictures may take.** Everything, as now, or a limit such as 2 GB, which is about 160 slide decks like the one above. The laptop stays on Everything.

- Below the limit nothing changes. Everything is on the iPad, also without internet.
- At the limit, the notes you haven't opened for the longest time give up their PDFs and pictures, just enough to make room for new ones. There is nothing to remember.

**Two choices in the "…" menu of a notebook, a page or a folder:**

- **Always keep on this iPad:** it is downloaded now and never leaves by itself. A folder includes what you add to it later. This is for the courses of this term, or for a trip.
- **Remove from this iPad:** frees the space right away. Your writing stays.

**Opening something that is away:** it opens at once, with your handwriting and the small picture of the page if there is one, and you can write. The PDF follows, and you see how far it is. After a break it goes on from where it stopped. Without internet, Inkove says so and gets it later.

**A small cloud** on the shelf marks what is not on this device.

**Settings shows where the space goes:** PDFs and pictures, handwriting, typed notes, and the biggest notebooks first, each with a Remove button. It also says whether Safari protects the storage.

## Safety rules

1. **Never the only copy.** A file leaves the iPad only when Drive has it, complete. Drive keeps a fingerprint (SHA-256) of the files stored in it, and Inkove already names its files by theirs, so it can check this without downloading. If it can't check, the file stays.
2. **Without Drive, or when Drive is full, nothing leaves.**
3. **What is open, kept or not sent yet stays.**
4. **One device keeps everything.** That makes two full copies: the laptop and Drive. Inkove says so if no device is set to Everything. If files disappear from Drive, the laptop puts them back the next time Inkove starts there, as it does today.
5. **Backups and exports are complete.** They get missing files first, or say which ones they could not get. Today they would leave them out without a word.
6. **Disconnecting Drive** while files are away asks first, and offers to download them.
7. **Nothing changes until you choose a limit.**

## Steps

### Step 0: one minute on the iPad

- [x] A small test page saves 200 MB in a few ways, deletes it, and shows how much space really comes back. It is `scripts/space-test.html`, and `npm run ipad` serves it at `/space-test.html`
- [x] Run it on the iPad. The answer decides where the big files will live

**Run on 31 December, in Safari 26.0 on the iPad.** The way that Inkove now stores new PDFs is the right one:

| 200 MB, saved and removed again | Space that came back | Time to save | Longest wait of a small save meanwhile |
|---|---|---|---|
| Inside the notes database, as before | none | 1.4 s | 192 ms |
| **As files of their own, as now** | **all of it** | **0.5 s** | **4 ms** |
| As files of their own, written the newer way | all of it | 11.0 s | 2,740 ms |
| In the browser's cache | all of it | 2.6 s | 42 ms |

- The database gave its space back only when all of it was deleted. So PDFs from before this version keep theirs until Inkove starts afresh on the iPad.
- Reading small pieces out of a big file takes about 2 ms each, and all of them were right.
- Safari lets one website use up to 38.7 GB on this iPad, so Safari's limit is not the problem. The iPad's own free space is.

The space is what Safari itself counts.

### Step 1: big files you can count on

- [x] A device keeps asking until a file has arrived, goes on with a broken download, and shows how far it is
- [x] New PDFs and pictures are files of their own, outside the notes database. Those already inside it stay there until they leave the device or are added again, because moving them all would take their space twice for a while
- [x] PDFs are read in pieces. In a trial with a 151 MB PDF, showing two of its pages took 41 MB instead of all 151, and the first page came after 0.26 s instead of 0.36 s
- [x] On the same Wi-Fi, a big PDF goes across in slices, so that live writing can pass it

**Done when:** all three cases in problem 1 end with the PDF on both devices. This step is worth doing even without the others.

**Built on 30 December, on the branch.** All three cases end with the PDF on both devices (`tests/browser/storage.mjs` and `storage-near.mjs`, in Chrome), also when the app is closed half way. While a PDF of 92 MB came over a direct connection, writing still showed on the other device within 0.9 seconds.

### Step 2: the limit, Keep and Remove

- [x] The storage part in Settings
- [x] The limit, Always keep, Remove, and the cloud on the shelf
- [x] A typed page keeps the place of a picture that is away, so that the text doesn't jump
- [x] All the safety rules, also in the help texts and on the privacy page

**Done when:** a device with a limit of 1 GB opens, writes in and syncs a library of 3 GB, and nothing is lost when the connection or the app is cut off at any moment.

**Built on 30 December, on the branch.** Tried in Chrome on the laptop, with a library of 3.1 GB (30 PDFs of 105 MB) and a limit of 1 GB:

- The second device filled up to 944 MB, and downloaded no more than that.
- 16 notebooks were opened and written in, while the app was killed 10 times and the connection was cut 4 times. No PDF was ever half there, the ones on the device were unchanged, and all the handwriting reached both devices.
- A PDF that was away came back in about a second, but from the same laptop. Over the internet it takes as long as the download.
- The pen is as fast as before.

The same with small libraries is in `tests/browser/space.mjs`, `space-safe.mjs` and `space-pictures.mjs`. A few things work a little differently from the plan above: files under 100 KB always stay, and what was open in the last ten minutes stays too, so a device can be over its limit for a while.

### Step 3: sync that stays light

- [x] A device joins only its small batches together, instead of sending everything again
- [x] PDFs that no note uses any more leave Drive after a long wait, in case a device that was offline still needs them

**Done when:** the 45 strokes in problem 3 send less than 0.1 MB instead of 3.9.

**Built on 30 December, on the branch.** In the same library, 45 single strokes send 0.03 MB instead of 3.94, and 150 strokes send 0.14 MB. Whatever you write goes up three times at most, however big the library is. PDFs that no note uses leave Drive after 60 days. A few things came with it:

- Sending everything again also repaired two cases by accident: connecting another Google account, and an emptied folder in Drive. Now a device notices both, and sends what is missing there. If the notes on a device are lost, they come back from Drive, also those that this device wrote itself.
- A device asks Drive only for what is new. After a year of writing, the list of all files would have been more traffic than the notes.
- Notes don't wait any more until all new PDFs have gone up.
- When Drive is full, Inkove says so.
- The version that is online and the new one work together on the same Drive (tried in both directions).

Not solved: if the connection breaks while a big PDF goes up, that PDF starts again from the beginning. I could not check from here whether Google lets a web page continue an upload.

### Step 4: lighter handwriting, if it is needed

- [ ] Pages you haven't touched for a while are packed, and unpacked when you open them. In a trial, the points of 1,000 strokes went from 564 KB to 59 KB, so a full page should take about a tenth of what it takes now

This is the biggest change to how ink is saved. It comes last, and only if Settings shows that handwriting is what fills the iPad.

## Trying it

`npm run ipad` on the laptop starts a trial version, with a test Drive that only exists on the laptop. It has its own library, so your real notes are not touched. Open the address it shows on both devices, with Chrome or Edge on the laptop. The first time, both browsers warn about the certificate.

- [x] Step 0: open the address with `/space-test.html` at the end on the iPad, and tap Start
- [x] In Settings, choose "Use the test Drive on this laptop" on both. Import a big PDF on the laptop, and see it come to the iPad
- [x] On the iPad, choose "Remove from this iPad" in the menu of that notebook. A cloud shows on it within a minute at most
- [x] Open it again: the first page shows at once, a little blurry. The PDF follows
- [ ] Write on the iPad while the PDF comes back, and see it on the laptop. It works in the engine that Safari is built on, but in the trial all the strokes were made on the laptop
- [ ] With the real Google Drive: remove one notebook from the iPad, and see the cloud

Only the real Google Drive can show one thing: whether it also gives the fingerprints of files in Inkove's hidden folder. Its documentation promises them for files stored in Drive, but says nothing about that folder. If it doesn't give them, nothing is lost, but nothing leaves the iPad either. Settings then keeps saying "Leaving", and Inkove needs another way to check. That is why the last point on the list matters.

## Left out on purpose

- **Taking whole notebooks away, handwriting included.** You couldn't write in them without internet, and links, search and sync would have to work with half a library. A mistake would lose notes, not copies of files. Step 4 saves most of that space without the risk.
- **Only downloading and removing by hand.** It works, but it is a chore for every single note. So it is there for when you want it, and the limit does the rest.
- **Folders that don't come to the iPad at all.** Their notes would vanish from search, and links to them would break.
- **Removing what wasn't opened for 30 days.** It takes files away even when there is plenty of room.
- **Smaller, blurrier copies of PDFs.** They look bad as soon as you zoom in to write.

## Limits

- Files come and go only while Inkove is open on the iPad, because Safari doesn't let web apps download in the background ([compatibility data](https://developer.mozilla.org/en-US/docs/Web/API/BackgroundFetchManager#browser_compatibility)). Before a trip, leave Inkove open until everything you keep has arrived. It shows how many are left.
- Drive has to hold everything, as it does now.
- Space that PDFs already take inside Safari's database is used again by new notes, but not given back (step 0), unless Inkove's data on the iPad is cleared once and synced again.

## Sources

- How much a website may store in Safari, and when it is cleared: [WebKit](https://webkit.org/blog/14403/updates-to-storage-policy/)
- The fingerprint of a file in Drive: [Drive API, files](https://developers.google.com/workspace/drive/api/reference/rest/v3/files). Downloading a part of a file: [Drive API, downloads](https://developers.google.com/workspace/drive/api/guides/manage-downloads)
- What counts towards Google storage: [Google](https://support.google.com/drive/answer/9312312?hl=en-GB)
- The same idea elsewhere: OneDrive has online-only files and ["Always keep on this device"](https://support.microsoft.com/en-us/onedrive/save-disk-space-with-onedrive-files-on-demand-for-windows). GoodNotes users [ask for it](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/40617130-automatic-offload-of-unused-notes). Zotero can download files [as they are needed](https://forums.zotero.org/discussion/comment/476436/), and people have also asked for [the whole library on the iPad](https://forums.zotero.org/discussion/comment/434563/), so both are needed
