# Dojo Tracker (version 1)

Student list, class schedule, check-in, belt/grading history. Plain HTML/CSS/JS, no build step.

## Setup (about 20 minutes)
1. **Supabase:** create a free project at supabase.com.
2. **Database:** open SQL Editor > New query, paste all of `schema.sql`, press Run.
3. **Keys:** Project Settings > API. Copy the Project URL and the `anon` public key into `config.js`. Never use the `service_role` key.
4. **Sign-in emails:** Authentication > Sign In / Providers > Email. For quick testing, turn OFF "Confirm email". Then Authentication > URL Configuration: set Site URL to your Netlify address once you have it.
5. **GitHub:** upload these files to a PRIVATE repo (all in the main folder, no subfolders).
6. **Netlify:** Add new site > Import from GitHub > pick the repo. No build command, publish directory is the root.
7. **First use:** open the site, Create account, name your school. Then in Supabase go to Authentication > Sign In / Providers and turn OFF "Allow new users to sign up" so strangers can't create accounts on your project.
8. Add your classes, add students, and try the Check-in tab on your phone.

## Back up
Settings > Download students / attendance, regularly.
