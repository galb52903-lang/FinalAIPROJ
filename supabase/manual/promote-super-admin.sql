-- Run ONCE, by hand, in the Supabase SQL Editor (which runs as the postgres role), after the super
-- admin has signed up and confirmed their email. There is no API, RPC or screen that can do this:
-- profiles.role has no update grant for signed-in users, and a trigger blocks role changes.
--
-- 1. Replace the email below with the super admin's sign-in email.
-- 2. Run it. It must report "UPDATE 1". If it reports "UPDATE 0", the user has not signed up yet.

update public.profiles
   set role = 'super_admin'
 where id = (select id from auth.users where email = 'replace-with-your-email@example.com');

-- Check:
select p.id, u.email, p.role from public.profiles p join auth.users u on u.id = p.id where p.role = 'super_admin';
