# Dojo Tracker (version 6)

Students, families, classes, check-in, belts and grading readiness, payments and invoices, automatic billing with Stripe, leads and trials, online sign-up with a signed waiver. Plain HTML/CSS/JS, no build step.

## New setup (about 20 minutes)
1. **Supabase:** create a free project at supabase.com.
2. **Database:** open SQL Editor > New query, paste all of `schema.sql`, press Run. Then a new query with all of `upgrade.sql`, press Run.
3. **Keys:** Project Settings > API. Copy the Project URL and the `anon` public key into `config.js`. Never use the `service_role` key.
4. **Sign-in emails:** follow LAUNCH.md step 1: Confirm email ON, add the `{{ .Token }}` code to the email templates, and set the Site URL to your web address.
5. **GitHub:** upload these files to a PRIVATE repo (all in the main folder, no subfolders).
6. **Netlify:** Add new site > Import from GitHub > pick the repo. No build command, publish directory is the root.
7. **First use:** open the site, tap Start a free trial, confirm your email and name your school. Keep "Allow new users to sign up" ON: dojos and parents create their own logins. To make a dojo free, set `comped` to true in the `schools` table.
8. Add your classes, then fill in **Settings**: plans, usual fee, how to pay, grading rules, waiver.

## Upgrading from an earlier version
Run `upgrade.sql` again in Supabase > SQL Editor (safe to run again; existing data is kept), then push the new files to GitHub. Delete `payments.sql` from the repo if it's there.

## Membership forms
People › **Forms**: start from the membership template (personal details, medical questions, emergency contact, photo consent, terms and signature) and edit any question, or build your own. Send a form from People › Students › Select › **Send form**, or from a student's page. Each parent gets a private link by email or text, fills it in and signs on their phone, with no login needed. Completed forms appear on the student's page and can be printed or saved as PDF. Parents who sign in also see any forms waiting for them.

## Put it on your phone's home screen
Open the site on your phone, sign in, then: **iPhone** Share > Add to Home Screen; **Android** Chrome menu > Add to Home screen / Install app. It opens full screen like an app.

## What's where
- **Check-in:** a Today strip (trials today, birthdays this week, new sign-ups, overdue payments). Regulars of the chosen class are listed first (switch to A–Z any time). Birthday and class-milestone tags (10th, 25th, 50th, 100th class…).
- **Billing selected students:** People > Students > Select > Create invoice. Use each student's plan, or one amount for everyone (gradings, camps, uniforms). Brothers and sisters can be combined into one family invoice.
- **Grading fees:** set one in Settings and it's offered (ticked) whenever you record a grading; it's billed to the family if they have one.
- **Select (multi-select):** on People > Students, Grading and Payments, tap **Select**, tick people or invoices (or "Select all shown"), then use the bar at the bottom: record grading, set plan, family, add attendance, email (BCC), archive; or mark invoices paid, change due dates, send reminders, delete.
- **Classes:** tap a class to edit it. Add finish times so each student's total training time adds up.
- **People > Students:** filters for Not seen (with Email/Text buttons to bring people back), New sign-ups (check and mark as checked), Overdue, Archived.
- **People > Families:** one parent pays for and gets emails for several kids. Give a family a "whole family" plan, or leave it empty to add up each child's plan.
- **People > Grading:** who has enough classes and months since their last grading. Change the rules in Settings.
- **People > Leads:** enquiries and trials: New > Trial booked > Trialled > Joined / Lost. "Convert to student" fills in the new student for you.
- **Payments:** "Bill everyone for the month" makes one invoice per family or student, using their plan. Email each from your own mail app, mark paid when money arrives.
- **Settings > Online forms:** links for the sign-up form (with waiver and signature) and the free trial form. Put the trial link behind the "Book a trial" button on your website, or paste the embed code into a page.

Have your waiver wording checked for your situation. The default text is a starting point, not legal advice.

## Selling it to other dojos
See **LAUNCH.md** for the full checklist: shared Supabase setup, Stripe subscriptions (`billing.ts`, `billing-webhook.ts`), your domain, the privacy policy and Google Play.

- New dojos sign up themselves and get a free trial. After it ends they subscribe on the website; until then their data stays readable but changes are paused.
- Parents sign in with an emailed code (Parents tab on the login screen) and see only the students their dojo has linked to their email.
- Member autopay (per-dojo Stripe) is switched off (`MEMBER_AUTOPAY: false` in config.js) until Stripe Connect is built.

## Back up
Settings > Back up your data: students, attendance, payments, leads. Do it regularly.
