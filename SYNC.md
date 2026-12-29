# Syncing Inkove between your devices

Inkove keeps your notes on each device. Sync keeps them the same on all your devices, in two ways:

- **Fast sync on the same Wi-Fi.** When your iPad and laptop are both open on the same Wi-Fi, every change goes straight across, usually in a fraction of a second. Your notes go directly from one device to the other, encrypted, and never leave your Wi-Fi.
- **Through Google Drive.** When your devices are apart, each one puts its changes in a hidden Inkove folder in your Google Drive, and picks up the other's from there. This happens every minute or so while Inkove is open, and soon after you change something.

Your devices also use Google Drive to find each other for fast sync. A web page can't look around the Wi-Fi by itself, so each device leaves a small note in your Drive that your other devices read. Only devices signed in to the same Google account find each other. Friends on the same Wi-Fi never see your notes.

If you edit the same page on two devices while they are apart, nothing is lost. Inkove merges the two versions: paragraphs, words and handwriting from both are kept. If the same words were changed on both devices, both versions stay, one after the other, for you to tidy up.

Inkove can only see its own hidden folder in your Drive. It can't see or change any of your other files.

## What it costs

Nothing. Google Drive gives every account 15 GB for free. Inkove uses Google's free developer tools, and Google doesn't charge for them at this size.

## Setting up Google Drive (once, about 10 minutes)

Google only lets an app use Drive if the app has its own ID. You make one for free, and then enter it in Inkove.

1. Go to https://console.cloud.google.com and sign in with your Google account.
2. At the top, open the project list and choose **New project**. Name it `Inkove` and create it.
3. In the search bar at the top, search for **Google Drive API**, open it and press **Enable**.
4. Open the menu (☰), then **Google Auth Platform** (or **APIs & Services → OAuth consent screen**). Press **Get started**:
   - App name: `Inkove`. Support email: your own address.
   - Audience: **External**.
   - Contact email: your own address. Agree and create.
5. Under **Data access**, press **Add or remove scopes**, search for `drive.appdata` and tick **See, create, and delete its own configuration data in your Google Drive**. Save.
6. Under **Audience**, press **Publish app** and confirm. This step matters: while an app is only in testing, Google signs you out every 7 days. Inkove asks only for its own folder, so Google shouldn't need to check the app first. If Google still asks for a check, leave the app in testing, add your own address under **Test users**, and sign in again once a week.
7. Under **Clients**, press **Create client**:
   - Application type: **Web application**. Name: `Inkove`.
   - **Authorized JavaScript origins**: add each of these
     - `https://nakib-saleh.github.io`
     - `https://localhost:8444`
     - `https://192-168-0-104.nip.io:8444`
   - **Authorized redirect URIs**: add each of these, with the slash at the end
     - `https://nakib-saleh.github.io/Inkove/`
     - `https://localhost:8444/`
     - `https://192-168-0-104.nip.io:8444/`
   - Press **Create**. Google shows a **Client ID** and a **Client secret**. Keep this window open.
8. In Inkove, open **Settings and backup**, then **Google project**. Paste the Client ID and the Client secret, and press **Save**.
9. Press **Connect Google Drive**. Google asks you to sign in and to let Inkove use its own folder. Then you're back in Inkove, and it syncs.

On your other devices, do steps 8 and 9 again. If a device is already connected to another one by fast sync, it gets the Google project from there, and you only need step 9.

The two lines with `localhost` and `nip.io` are only for trying Inkove from the laptop. `192-168-0-104` is the laptop's Wi-Fi address written with dashes. If the laptop's address changes, add the new one the same way.

### About the client secret

Google calls it a secret, but an app that runs in the browser can't really keep one: anyone using the app could find it. That is fine here. All it allows is asking people to sign in to *your* Inkove project, and each person still has to agree in Google's own window. It never gives access to anyone's Drive by itself. Still, don't post it publicly.

## Friends

Each friend uses their own Google account, so their notes stay in their own Drive. Friends can use the same Google project. They enter the same Client ID and secret, and Google asks each of them to agree.

## Using both devices at once

While fast sync connects your devices, a small button at the top of every page, notebook and database opens it on the other device, at the same place. If someone is writing or typing there, a small bar asks first instead.

**Send to** puts something at the cursor of the typed page that is open on the other device. Choose ink with the lasso and press the three dots, or open the menu of a sketch, a notebook page in the page overview, or a notebook page shown in a typed page. Part of a notebook page arrives as a live view of that page, and handwriting from a typed page arrives as handwriting. One undo on the other device takes it away again.

Both only work over fast sync. Through Google Drive alone, the other device isn't reachable at that moment.

## When a device runs short of space

What you type and write by hand is always on every device. PDFs and pictures take the most space, so you can limit how much of that a device holds. In **Settings and backup**, under **Space on this iPad**, choose for example 2 GB. Devices without a limit keep everything, as before.

- **When the limit is reached**, the notes you haven't opened for the longest time give up their PDFs and pictures. Your handwriting stays, and so does a small picture of each file.
- **A small cloud** on a note means that some of its files are not on this device. Open the note and they come, from another device on the same Wi-Fi or from Google Drive. You can write while they are on their way.
- **Always keep on this iPad**, in the ⋯ menu of a notebook, a page or a folder, gets its files now and never removes them by itself. A folder includes what you put in it later. Before a trip without internet, do this and leave Inkove open until everything is there. Settings shows how much is still to come.
- **Remove from this iPad**, in the same menu, frees the space at once.

A file only leaves a device after Google Drive has said that it holds the same file, complete. So a limit needs Google Drive. Leave one device without a limit, such as your laptop. Then there are always two full copies of everything: that device and Google Drive.

## What is in your Google Drive

Inkove's folder there holds everything: your notes, and each PDF and picture once, however many notes use it. Syncing sends only what you changed, no matter how big your library is.

When you delete a note for good, its PDFs and pictures leave Google Drive about two months later. They wait that long in case a device that was offline still needs them.

If you connect a different Google account, or delete the folder while a device is still connected, that device puts everything it has into Drive again.

## When something seems stuck

- **The sidebar says "Sign in to Google again".** Google has ended the sign-in, for example after you changed your password. Open Settings and press **Sign in to Google**. Nothing written meanwhile is lost: it syncs once you're signed in.
- **Fast sync doesn't connect.** Both devices need Inkove open and on screen, on the same Wi-Fi, and connected to the same Google Drive. Finding each other takes a few seconds. An iPad stops fast sync when Inkove is in the background, and reconnects when you come back.
- **Turning sync off.** In Settings, **Disconnect** stops Google Drive sync on that device. Your notes stay on the device. If some of your PDFs and pictures are only in Google Drive, Inkove asks first and can get them back.
- **"Google Drive is full".** The free 15 GB are shared by Drive, Gmail and Google Photos. Make some room there, and syncing goes on by itself. Your notes stay on your devices meanwhile, and nothing leaves them.
- **A PDF or picture doesn't come.** Without internet, it comes when you're online again. If the page says that it isn't in Google Drive yet, open Inkove on the device where you added it and leave it open for a moment.
