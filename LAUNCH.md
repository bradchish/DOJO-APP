# Launch guide: selling KyuConnect

Work through these in order. Steps 1 to 4 make the web app sellable. Step 5 puts it on Google Play.

## 0. Decide these first
- **Product name.** It appears on the Play Store, on the login screen (`APP_NAME` in `config.js`) and in `manifest.webmanifest`. Changing it later is easy on the web but means a new store listing.
- **Your domain**, e.g. `app.yourbrand.com`. Set it up **before** the Android app: the app is tied to the domain, and moving it later means re-doing step 5.
- **Business details.** An ABN for invoices and the privacy policy. If you register a Google Play **organization** account (step 5), you'll need a D-U-N-S number, which can take weeks, so apply early.

## 1. Supabase (one shared project for every dojo)
Your existing project becomes the shared one. Your own dojo is marked **comped** (free) automatically.
1. SQL Editor: run `upgrade.sql` (safe to re-run). New projects: `schema.sql` first, then `upgrade.sql`.
2. **Authentication > Sign In / Providers > Email**
   - **Allow new users to sign up: ON** (dojos sign up themselves; parents sign in with a code).
   - **Confirm email: ON**.
3. **Authentication > URL Configuration**: Site URL = your domain. Add it under Redirect URLs too.
4. **Authentication > Emails (templates)**: in **Magic Link** *and* **Confirm signup**, add the code so parents can type it in:
   `<p>Your sign-in code is <strong>{{ .Token }}</strong></p>`
   Keep the existing link as well.
5. **Custom email sending (SMTP)**: Supabase's built-in email is for testing only and is heavily rate-limited. Connect an email service (e.g. Resend, Postmark, Amazon SES) under Authentication > Emails > SMTP settings, sending from your domain.
6. **Plan**: move to a paid Supabase plan before charging customers. Free projects can be paused when inactive and don't include daily backups.

## 1b. Text-message sign-in for parents (optional)
Parents can sign in with a code sent to their mobile. Supabase needs an SMS provider to send the texts (Twilio is the most common; you pay the provider per text).
1. Create an account with an SMS provider Supabase supports (e.g. Twilio) and buy or verify a sending number or sender ID that works in Australia.
2. Supabase › Authentication › Sign In / Providers › **Phone**: turn it on, choose the provider, paste its credentials, and save.
3. Test it: on the login screen tap Parents › Mobile, enter your number, and check the code arrives.
Until this is set up, choosing Mobile shows "Text message sign-in isn't switched on yet" and parents can use email instead.

## 1c. Remove the "Powered by Netlify" badge
Netlify › your project › Project configuration › General › **Powered by Netlify badge** › turn it off › Save. No redeploy needed.

## 1d. Emails, files, messages, automatic billing (versions 8 to 10)
KyuConnect sends emails itself (invoices, reminders, "we miss you" messages, birthday wishes, grading invitations and announcements), from "<Dojo name> via KyuConnect". Replies go to the dojo.

1. **Upgrade the database.** Supabase › SQL Editor › New query › paste all of `upgrade.sql` › Run. It's safe to run again. It adds payment methods, billing periods, 2027 NSW and QLD terms and holidays, instructor logins, membership holds, the syllabus, grading days, announcements, self check-in and reports.
2. **Resend API key.** In Resend, go to API Keys › Create API key with "Sending access" only, then copy it. In Supabase, go to Edge Functions › Secrets and add:
   - `RESEND_API_KEY`: the key you just copied
   - `FROM_EMAIL`: `hello@kyuconnect.com.au` (any address at your verified domain works; you don't need a real mailbox)
   - `APP_URL`: `https://app.kyuconnect.com.au`
   - `CRON_SECRET`: a long random password you make up (e.g. 40 letters and numbers). Keep a copy for step 5.
3. **Function `send-email`.** Create a new function named exactly `send-email`, paste in `send-email.ts`, and Deploy. Leave **Verify JWT ON**.
3b. **Function `files`.** Create a new function named exactly `files`, paste in `files.ts`, and Deploy. Leave **Verify JWT ON**. It hands out one-hour links to photos, videos and documents after checking who's allowed to see them.
3c. **Storage.** `upgrade.sql` creates a private bucket called `dojo-files`. Check it's there in **Storage** and marked **Private** (if it isn't, create it yourself with that exact name and leave "Public bucket" off). Then go to **Project Settings › Storage** and set the **upload file size limit** to **200 MB** so dojos can upload short videos. Longer videos are better on YouTube as "Unlisted" links.
4. **Function `daily-billing`.** Create a new function named exactly `daily-billing`, paste in `daily-billing.ts`, and Deploy. Then open its Details and turn **Verify JWT OFF** (it checks your CRON_SECRET instead).
5. **Schedule it daily.** In the SQL Editor, paste `automation.sql`, replace `PASTE_YOUR_CRON_SECRET` with the same secret as step 2, and Run. It runs every morning at 7 or 8 am Sydney time. It creates the month's or term's invoices for dojos that switched automatic billing on, emails them, and sends one reminder for overdue invoices.
6. **Changing email addresses.** Supabase › Authentication › Emails › "Change email address" template: make sure it's switched on (it is by default). With "Secure email change" on, people confirm from both their old and new address.
7. **Upload the files to GitHub** as usual, including the new `qr.js`. Don't upload over your own `config.js` unless you've copied your keys and price into it.
8. **Test.** In the app:
   - In Settings › Payment methods, tick Bank transfer and fill it in, then Save.
   - In Payments › Create invoices, invoice yourself with your own email and press "Create and email". The email should arrive within a minute. If it doesn't, check Edge Functions › send-email › Logs.
   - On Home, post an announcement with "Also email it" ticked, then open the members page as a parent to see it.
   - In Settings › Staff logins, invite a second email address of yours, open the invite link in a private window and create the login. You should land in the dojo as an instructor without the Payments tab.

**Every December:** next year's term and holiday dates need adding. Ask Claude for "the 20XX terms and holidays SQL for KyuConnect" and run it in the SQL Editor. Until then, the term choices in the app only go to the end of 2027.

## 1e. Doing a free setup for a new dojo
Every plan advertises free setup. When a dojo emails kyusupport@gmail.com asking for it:
1. **Get a login for support work.** Create a KyuConnect login with kyusupport@gmail.com (not your own dojo's login). A login can belong to one dojo at a time, so do setups one after another.
2. Ask the dojo to **invite kyusupport@gmail.com as an Owner** in Settings › Staff logins, and to send their export from their old app (members, plus attendance check-ins if they have them).
3. Open the invite link, sign in with the support login, and go to **Settings › Import**. Pick their old app, upload the file, check the columns and belts, and import. Then import attendance.
4. Check People for anything odd, and add their belt list in Settings › School if their ranks didn't match.
5. Tell the owner it's done. They (not you) should send the parents' welcome email when they're ready, from People: **Select › Email**, or from the import's "Email parents" button if they run it themselves.
6. Ask them to **remove kyusupport@gmail.com** in Settings › Staff logins, and **delete the file** they sent you within 7 days (that's what the privacy policy promises).

## 2. Stripe (dojos paying you)
KyuConnect has three plans, priced by **active students** and **locations** (archived and on-hold students don't count). Every plan has every feature and unlimited staff logins. Free trials and free (comped) dojos have no limits. Each plan can be paid monthly or yearly (yearly = 2 months free).

| Plan | Students | Locations | Monthly | Yearly |
|---|---|---|---|---|
| Starter | up to 50 | 1 | $29 | $290 |
| Club | up to 150 | 2 | $49 | $490 |
| Academy | unlimited | unlimited | $79 | $790 |

**All of this lives in one place: Supabase › Table Editor › `subscription_plans`.** Change a limit, the price shown or a Stripe price ID there and it takes effect straight away (no code, no redeploy). Leave `students` or `locations` empty for unlimited. Set `active` to false to stop offering a plan (dojos already on it keep it). Lowering a limit never deletes anything: a dojo over the new limit just can't add more until it's under again.

Changing a price: in Stripe, add a new price to the product (you can't edit a price), then put the new `price_...` ID and the new price text in the table. New subscribers pay the new price; existing ones stay on their old price.

1. **Stripe › Product catalogue**: add three products, **KyuConnect Starter**, **KyuConnect Club** and **KyuConnect Academy**. Give each **two recurring prices in AUD**: monthly ($29, $49, $79) and yearly ($290, $490, $790). Copy each price ID (`price_...`) into `subscription_plans`: monthly ones in `stripe_month`, yearly ones in `stripe_year`. The billing function refuses a checkout if a Stripe price doesn't match the table (amount, AUD, monthly or yearly), so a wrong ID can't charge the wrong amount.
1b. **Founding member code (FOUNDER):** Stripe › Product catalogue › **Coupons** › Create coupon: e.g. 20% off, **Duration: Forever**, name "Founding member". Then on that coupon, **Add promotion code**: code `FOUNDER`, and tick "Limit the number of times this code can be redeemed" (e.g. 20). The app only accepts codes on yearly plans. "Forever" means the discount stays for as long as they stay subscribed; if they switch to monthly the app warns them and removes it, and if they cancel it's gone.
2. **Settings › Billing › Customer portal**: turn it on, and allow customers to update payment methods, view invoices and cancel. Keep **plan switching OFF** in the portal: dojos switch plans inside KyuConnect, which checks their student and location limits and protects founding member prices.
3. **Supabase › Edge Functions** › Deploy a new function › Via editor:
   - `billing`: paste `billing.ts`. Leave **Verify JWT ON**.
   - `billing-webhook`: paste `billing-webhook.ts`. Turn **Verify JWT OFF**.
   - If you already have these, open each one, replace all the code with the new file, and Deploy again.
4. **Stripe › Developers › Webhooks** › Add endpoint:
   - URL: `https://YOUR-PROJECT.supabase.co/functions/v1/billing-webhook`
   - Events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`.
   - Copy the signing secret.
5. **Supabase › Edge Functions › Secrets**: add
   - `STRIPE_SECRET_KEY`
   - (The older `STRIPE_PRICE_STARTER`, `STRIPE_PRICE_CLUB`, `STRIPE_PRICE_ACADEMY` secrets still work for monthly prices if `stripe_month` is empty in the table, but the table is the place to keep them now.)
   - `STRIPE_BILLING_WEBHOOK_SECRET`
   - (Your old `STRIPE_PRICE_ID` can stay. Anyone already subscribed on it counts as Academy, with no limit.)

Do all of this in Stripe **Test mode** first (card 4242 4242 4242 4242). Then repeat it with live keys, live prices and a live webhook.

## 3. Netlify
1. Domain management: add your custom domain (HTTPS is automatic).
2. Push all files, including the `.well-known` folder.
   In GitHub's web upload, use "Add file > Create new file" and type the path `.well-known/assetlinks.json`.
3. Fill in `config.js`: `APP_NAME`, `PRICE_TEXT`, `SUPPORT_EMAIL`.
4. Fill in every [bracket] in `privacy.html` and have it reviewed. It has to be public for Google Play.

## 4. Test the whole journey (Stripe test mode)
- [ ] In a private browser window: Start a free trial → confirm email → name the dojo → add a class, a family and a student.
- [ ] Settings › Subscription › Subscribe → pay with 4242… → it shows "Subscription active".
- [ ] In the database (Table editor › schools), set that test dojo's `trial_ends` to yesterday and `subscription_status` to `trialing`. You should see the subscribe screen, and changes should be blocked.
- [ ] On the family page: Parent access › add an email you can read › Send login steps.
- [ ] As that parent: tap Parents › enter the email › type the code → you see only that family, with belts, attendance and invoices. Update a phone number.
- [ ] Settings › Manage billing › cancel → after Stripe processes it, the dojo shows as cancelled.

## 5. Google Play
The app goes on Google Play as a "Trusted Web Activity": a small Android app that opens app.kyuconnect.com.au full screen. Every update you push to GitHub shows up in the Android app straight away; you only rebuild it to change the name or icon.

1. **Developer account** at play.google.com/console (one-off fee, plus identity checks).
   - A **personal** account must run a closed test with **12 testers for 14 days in a row** before going public. Your own dojo's parents are perfect testers.
   - An **organization** account skips that, but needs a D-U-N-S number.
2. **Build the Android app** at **pwabuilder.com**: enter `https://app.kyuconnect.com.au` › Package for stores › Android › Options:
   - **Package ID**: `au.com.kyuconnect.app`. This can **never** change.
   - **App name** and **Launcher name**: `KyuConnect`.
   - **Start URL**: `/?app=android#/home`. This is how the app knows to hide prices and Subscribe buttons, which Google's payments policy requires.
   - **Status bar and splash colour**: `#14161c`.
   - **Signing key**: "Create new". Download the zip and **back up the key file and the passwords in signing-key-info.txt** somewhere safe (e.g. a password manager and a USB stick). Without them you can't update the app.
   - Check the package targets the Android version Google currently requires; Play Console tells you if not.
3. **Play Console** › Create app: name KyuConnect, default language English (Australia), App, Free. Upload the `.aab` from the zip to **Closed testing** (or Internal testing first to try it yourself).
4. **Link the app to your site** so it opens without an address bar:
   - Play Console › Test and release › App integrity › **App signing**: copy the **SHA-256** of the *App signing key certificate* (and of the *Upload key certificate*).
   - Open `.well-known/assetlinks.json` in this project. Put `au.com.kyuconnect.app` as the package name and both fingerprints in the list, e.g. `["AA:BB:…", "CC:DD:…"]`. Upload it to GitHub.
   - Check `https://app.kyuconnect.com.au/.well-known/assetlinks.json` opens in a browser. If the app still shows an address bar, a fingerprint is wrong.
5. **Store listing**:
   - App icon: `icon-512.png`. Feature graphic: `feature-graphic.png` (1024×500, in this project).
   - At least 2 phone screenshots: take them on your phone (Check-in, a student, the parents' Progress page).
   - Short description (80 characters), e.g. "Check-in, belts, gradings and payments for martial arts schools."
   - Full description, contact email `kyusupport@gmail.com`, category **Business**.
   - Privacy policy URL: `https://app.kyuconnect.com.au/privacy.html`.
6. **App content** (Policy › App content):
   - **App access**: reviewers need a login. Create a demo dojo (mark it comped in the `schools` table), add a few sample students (e.g. John Smith), and give Google the staff email and password.
   - **Ads**: no ads. **Target audience**: 18 and over (the app is for dojo staff and parents; don't target children).
   - **Data safety**: declare names, emails, phone numbers, dates of birth, photos (profile photos and uploads), health info (medical notes and forms), messages, invoices (no card details), feedback. Data is encrypted in transit. Users can delete their account in the app.
   - **Account deletion URL**: `https://app.kyuconnect.com.au/privacy.html#delete-account`. (In the app: Settings › Your login › Delete my account, or Me › Delete my account for parents.)
7. **Closed test**: add at least 12 testers (an email list or a Google Group), send them the opt-in link, and keep them opted in for 14 days. Then Dashboard › **Apply for production**. Google usually replies within about a week.
8. **No buying inside the app.** Never add prices, "Subscribe" buttons or links to your pricing page inside the Android app. Dojos subscribe on your website. The app hides these when opened from the Play Store build (that's what `?app=android` does). Parents paying their dojo for classes is fine: that's a real-world service.

## 1f. Version 14: phone notifications, online payments, bookings and more
Do these once, for the whole app.

**Database:** run all of upgrade.sql again (SQL Editor › New query › paste › Run). It's safe to re-run.

**New and changed functions** (Edge Functions › Deploy, or `supabase functions deploy <name>`):
- `push` (new) and `pay` (new): leave "Verify JWT" ON.
- `pay-webhook` (new): turn "Verify JWT" OFF (Stripe calls it, not a signed-in user).
- `daily-billing` (changed): redeploy. It now also charges automatic payments, sends free trial follow-ups and phone notifications for invoices. The schedule doesn't change.

**Phone notification keys:** sign in to the app, go to `https://app.kyuconnect.com.au/#/push-keys`, and add the two values to Supabase › Edge Functions › Secrets as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. Make them once only: new keys switch off every device that already turned notifications on.

**Stripe Connect (dojos taking payments from parents):**
1. Stripe Dashboard › Connect › Get started. Choose platform type "Platform or marketplace", and Express accounts. Fill in the platform profile (Australia).
2. Developers › Webhooks › Add endpoint: `https://<project>.supabase.co/functions/v1/pay-webhook`, "Listen to: Events on Connected accounts", events `account.updated`, `checkout.session.completed`, `payment_intent.succeeded`, `payment_intent.payment_failed`. Copy its signing secret into Supabase Secrets as `STRIPE_CONNECT_WEBHOOK_SECRET`. (This is a second webhook: keep the billing one as it is.)
3. Optional: `PLATFORM_FEE_PERCENT` (0 to 10) takes that percentage of each parent payment for KyuConnect. Leave it unset to take nothing.
4. `STRIPE_SECRET_KEY` is the same secret you already have. It stays in Supabase Secrets only.
5. Test in Stripe test mode first: Settings › Online payments › Connect with Stripe, use Stripe's test details, then pay an invoice from a parent login with card 4242 4242 4242 4242.

## 1g. Sign-in codes and upload size (Supabase settings, do once)
**Parents' sign-in code.** Supabase sends a *link* the first time someone signs in, and a code after that. Make both emails show the code:
1. Supabase › Authentication › **Email Templates** › **Confirm signup**: replace the message with:
   `<h2>Your sign-in code</h2><p>Enter this code in KyuConnect:</p><p style="font-size:26px;letter-spacing:4px"><b>{{ .Token }}</b></p><p>If you didn't ask for this, you can ignore this email.</p>`
2. Do the same for **Magic Link**.
3. Optional: Authentication › Sign In / Providers › **Email** › *Email OTP Length* = 6. (The app accepts 6 or 8 digits either way.)
Text-message codes use the SMS template (`{{ .Code }}`) and work the same way, once an SMS provider is set up (section 1b).

**Video uploads.** Supabase's project-wide upload limit is 50 MB by default, which a short 4K phone video can go over. Supabase › Project Settings › **Storage** › *Upload file size limit*: set it to **200 MB**.

## 1h. Version 17 (Build 20): events, and classes in school terms only
Run `upgrade.sql` again (Supabase › SQL Editor). Nothing else to set up: no new functions or secrets.
- **School holiday dates.** "School terms only" classes skip the dates in the `school_holidays` table for the dojo's state (NSW or QLD). Add each new year's holidays to `upgrade.sql` (section 8c) and run it again, before the year starts.
- **Stripe key for Connect.** The restricted key in Supabase Secrets (`STRIPE_SECRET_KEY`) needs **Write** for *Accounts*, *Account Links* and *Login Links* (Stripe › Developers › API keys › edit the key), or "Connect with Stripe" fails with "Permission denied".

## What's not built yet
- **iPhone App Store.** Apple doesn't accept web apps as-is; that needs a native wrapper. Meanwhile, iPhone users can use Safari › Share › Add to Home Screen.
