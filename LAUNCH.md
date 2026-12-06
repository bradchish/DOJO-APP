# Launch guide: selling Dojo Tracker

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

## 2. Stripe (dojos paying you)
1. Product catalogue > add a product, e.g. "Dojo Tracker", with a **recurring monthly price**. Copy the price ID (`price_...`).
   Put the same price in `PRICE_TEXT` in `config.js`.
2. Settings > Billing > **Customer portal**: turn it on, and allow customers to update payment methods, view invoices and cancel.
3. **Supabase > Edge Functions** > Deploy a new function > Via editor:
   - `billing`: paste `billing.ts`. Leave **Verify JWT ON**.
   - `billing-webhook`: paste `billing-webhook.ts`. Turn **Verify JWT OFF**.
4. **Stripe > Developers > Webhooks** > Add endpoint:
   - URL: `https://YOUR-PROJECT.supabase.co/functions/v1/billing-webhook`
   - Events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`.
   - Copy the signing secret.
5. **Supabase > Edge Functions > Secrets**: add
   - `STRIPE_SECRET_KEY`
   - `STRIPE_PRICE_ID`
   - `STRIPE_BILLING_WEBHOOK_SECRET`

Do all of this in Stripe **Test mode** first (card 4242 4242 4242 4242). Then repeat it with live keys, a live price and a live webhook.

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
1. **Developer account** at play.google.com/console (one-off fee).
   - A **personal** account must run a closed test with **12 testers for 14 days** before going public. Your own dojo's parents are perfect testers.
   - An **organization** account skips that, but needs a D-U-N-S number.
2. **Build the Android app** at **pwabuilder.com**: enter your domain › Package for stores › Android.
   - **Package ID**: e.g. `com.yourbrand.dojotracker`. This can **never** change.
   - **Start URL**: `/?app=android`. This is how the app knows to hide prices and Subscribe buttons, which Google's payments policy requires.
   - **Signing key**: let PWABuilder create one, then **back up the key file and passwords somewhere safe**. Without them you can't update the app.
   - Before uploading, check that the package targets the Android API level Google currently requires. Play Console tells you if it doesn't.
3. **Play Console** › Create app › upload the `.aab` (start in **Closed testing**).
4. **Link the app to your site.** Play Console › Test and release › App integrity › App signing: copy the **SHA-256 fingerprint**. Put it and your package ID into `.well-known/assetlinks.json`, then push. Until you do, the app shows a browser address bar.
5. **Store listing**:
   - 512×512 icon (use `icon-512.png`)
   - 1024×500 feature graphic
   - at least 2 phone screenshots
   - short and full description
   - privacy policy URL (`https://your-domain/privacy.html`)
6. **App content**:
   - **Target audience**: 18+. The app is for dojo staff and parents. Don't target children; Google's Families rules don't suit this kind of app.
   - **Data safety**: declare
     - names, emails, phone numbers
     - dates of birth
     - health info (injury/medical notes)
     - financial info (invoices)
     - signatures/photos
     - that data is encrypted in transit and that users can request deletion.
   - **App access**: reviewers need a login. Create a demo dojo (mark it comped in the `schools` table), add sample students, and give Google the staff email and password.
7. **No buying inside the app.** Never add prices, "Subscribe" buttons or links to your pricing page inside the Android app. Dojos subscribe on your website; Google allows the app to be login-only. The app already hides these when opened from the Play Store build.

## What's not built yet
- **Several staff logins per dojo** (e.g. instructors). Each dojo currently has one owner login.
- **Member autopay per dojo** (Stripe Connect). Invoices and manual payment tracking work now.
- **iPhone App Store.** Apple doesn't accept web apps as-is; that needs a native wrapper. Meanwhile, iPhone users can use Safari › Share › Add to Home Screen.
