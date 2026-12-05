# Dojo Tracker (version 5)

Students, families, classes, check-in, belts and grading readiness, payments and invoices, automatic billing with Stripe, leads and trials, online sign-up with a signed waiver. Plain HTML/CSS/JS, no build step.

## New setup (about 20 minutes)
1. **Supabase:** create a free project at supabase.com.
2. **Database:** open SQL Editor > New query, paste all of `schema.sql`, press Run. Then a new query with all of `upgrade.sql`, press Run.
3. **Keys:** Project Settings > API. Copy the Project URL and the `anon` public key into `config.js`. Never use the `service_role` key.
4. **Sign-in emails:** Authentication > Sign In / Providers > Email. For quick testing, turn OFF "Confirm email". Then Authentication > URL Configuration: set Site URL to your Netlify address once you have it.
5. **GitHub:** upload these files to a PRIVATE repo (all in the main folder, no subfolders).
6. **Netlify:** Add new site > Import from GitHub > pick the repo. No build command, publish directory is the root.
7. **First use:** open the site, Create account, name your school. Then in Supabase go to Authentication > Sign In / Providers and turn OFF "Allow new users to sign up" so strangers can't create accounts on your project. (The public sign-up and trial forms still work; they don't create logins.)
8. Add your classes, then fill in **Settings**: plans, usual fee, how to pay, grading rules, waiver.

## Upgrading from an earlier version
Run `upgrade.sql` again in Supabase > SQL Editor (safe to run again; existing data is kept), then push the new files to GitHub. Delete `payments.sql` from the repo if it's there.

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

## Automatic billing with Stripe (optional)
Families or students on autopay are charged by Stripe every month. Each payment shows up in Payments as paid, and the monthly "Bill everyone" skips them.

1. **Stripe account:** sign up at stripe.com (use Test mode first). Under Settings > Payment methods, turn on Cards and **BECS Direct Debit** (Australian bank accounts).
2. **A payment link per plan:** Stripe > Product catalogue > add a product, e.g. "Kids 2x week", with a **recurring** monthly price. Then Payment Links > New > pick that product. Copy the link (`https://buy.stripe.com/...`).
3. **In Dojo Tracker:** Settings > Plans > open the plan > paste the link into "Stripe payment link" > Save.
4. **Webhook function in Supabase:** Edge Functions > Deploy a new function > Via editor. Name it exactly `stripe-webhook`, paste in all of `stripe-webhook.ts`, Deploy. In that function's settings turn **off** "Verify JWT" (Stripe can't log in to Supabase; the function checks Stripe's signature instead).
5. **Webhook in Stripe:** Developers > Webhooks > Add endpoint. URL: `https://YOUR-PROJECT.supabase.co/functions/v1/stripe-webhook`. Events: `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`. Copy the signing secret (`whsec_...`).
6. **Secrets in Supabase:** Edge Functions > Secrets. Add `STRIPE_SECRET_KEY` (Stripe > Developers > API keys, `sk_test_...` or `sk_live_...`) and `STRIPE_WEBHOOK_SECRET` (the `whsec_...`).
7. **Use it:** on a family or student page, "Email autopay link". When they finish Stripe's page it switches to "Autopay on" by itself.

Test it in Stripe Test mode with card 4242 4242 4242 4242 before switching to live keys (live mode needs its own payment links, webhook and secrets). Cancel or change someone's autopay in the Stripe dashboard. Stripe charges a fee per payment; check their pricing page.

## Back up
Settings > Back up your data: students, attendance, payments, leads. Do it regularly.
