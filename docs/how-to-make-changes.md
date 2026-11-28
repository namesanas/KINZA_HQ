# How to make a change and get it live (beginner's workflow)

This is the step-by-step routine for changing **KINZA HQ** (the founders' app) or the **KINZA NOIR website**, and getting the change onto the internet.
You don't need to be a programmer. Follow the steps in order, and ask Claude to do the coding parts.

---

## 1. The big picture: where everything lives

There are **four places**. A change starts on your laptop and flows outward.

```
 YOUR LAPTOP ──push──▶ GITHUB ──automatic──▶ CLOUDFLARE ──▶ people open the site
 (the folders)         (stores the code)     (hosts it online)
                                    │
 SUPABASE (database + logins) ◀─────┘  the HQ app reads and writes here
```

| Place | What it holds | Address |
|---|---|---|
| **Laptop** | The project folders you edit: `Kinza Noir\kinza-hq` and `Kinza Noir\kinza-noir-website` | your computer |
| **GitHub** | The official copy of the code and every version ever saved | github.com/namesanas/KINZA_HQ (+ the website repo) |
| **Cloudflare** | Builds the code into a website and puts it online, **automatically after every push** | dash.cloudflare.com (log in with kinzanoir.hq@gmail.com) |
| **Supabase** | HQ's database (orders, stock, money…) and the founders' logins | supabase.com (project `jmbftrtnhepgmbssnjxu`) |
| **name.com** | Where the `kinzanoir.live` domain was bought | name.com |
| **Zoho Mail** | The `@kinzanoir.live` email inboxes | mail.zoho.in |

**The one rule to remember:**
- Code changes go **Laptop → GitHub → Cloudflare** (automatic after you push).
- Database changes are the one exception. You must also **run them in Supabase yourself** (section 5).

---

## 2. One-time setup on a new laptop

Do this once per computer.

1. Install **Git**: https://git-scm.com/download/win (accept all the defaults).
2. Install **Node.js 22 LTS**: https://nodejs.org
3. (Optional but nice) Install **VS Code**: https://code.visualstudio.com
4. Open **Git Bash** (installed with Git) and tell Git who you are:
   ```bash
   git config --global user.name "Anas Khan"
   git config --global user.email "your-email@example.com"
   ```
5. Get the code:
   ```bash
   cd ~/Pictures
   git clone https://github.com/namesanas/KINZA_HQ.git kinza-hq
   cd kinza-hq
   npm install
   ```
   The first time you push, a GitHub login window pops up. Sign in once and Windows remembers it.

---

## 3. The everyday routine (every change, every time)

### Step 1: Get the latest code first
Someone else may have pushed changes. Always start with:
```bash
cd "~/Pictures/Feedback/Kinza Noir/kinza-hq"
git pull
```

### Step 2: Make the change
Either edit the file yourself, or ask Claude in this folder. Good requests look like:
- "In KINZA HQ, add a 'Gift wrap' checkbox to the order form."
- "On the website, change the price of the Through-Needle tee to ₹1,299."
- "Add a new expense category called 'Photoshoot'."

### Step 3: Try it on your laptop before it goes live
```bash
npm run dev:sandbox
```
Open the address it prints (usually http://localhost:5173). This is the **sandbox**: fake data stored only in your browser, so you can't break anything real. Click around and check the change.
Press `Ctrl + C` in the terminal to stop it.

For the **website** folder, use `npm run dev` instead.

### Step 4: Run the safety checks (HQ only)
```bash
npm run typecheck
npm test
```
Both must finish without errors. If something is red, don't push; ask Claude to fix it.

### Step 5: Save a version and send it to GitHub
```bash
git add -A
git commit -m "Short description of what you changed"
git push
```
- `add` picks the changed files.
- `commit` saves a version with a label.
- `push` uploads it to GitHub.

### Step 6: Cloudflare deploys it automatically
1. Go to dash.cloudflare.com → **Workers & Pages** → your project → **Deployments**.
2. A new build appears within a minute and takes 1–3 minutes.
3. When it says **Success**, open the live site and check your change.
4. If it says **Failed**, open it, copy the last red lines of the log, and give them to Claude.

**That's it.** Steps 1 → 6 are the whole routine for any screen, text, button or website content change.

---

## 4. Which kind of change is it? (cheat sheet)

| You want to change… | Where | Then |
|---|---|---|
| A screen, button, text or layout in HQ | `kinza-hq/src/…` | Routine (section 3) |
| A rule or calculation in HQ, or a new field or table | a **new** file in `kinza-hq/supabase/migrations/` | Routine **+ section 5** |
| Website products, prices, sizes | `kinza-noir-website/content/products.ts` | Routine, in the website folder |
| Website text, WhatsApp number, Instagram link | `kinza-noir-website/content/site.ts` | Routine, in the website folder |
| Website product photos | put them in `kinza-noir-website/content/images/` | Routine, in the website folder |
| A Cloudflare setting (e.g. the Supabase key) | Cloudflare → project → Settings → Variables | Redeploy (section 7) |
| A founder's login email or password | Supabase → Authentication → Users | Nothing else |
| A founder's permissions or ownership | **Inside HQ**, via a proposal and vote | Nothing else (by design, never by editing the database) |
| Business decisions (spending limit, reinvestment date) | **Inside HQ** → Settings → Business → Propose a change | Nothing else |
| The user guide PDF | `kinza-hq/docs/guide/guide.html` | `node scripts/make-guide-pdf.mjs`, then routine |

---

## 5. Database changes (HQ only, so be careful)

The database holds real business records. Treat changes with extra care.

**Rules**
- **Never edit or delete an old file** in `supabase/migrations/`. Always **add a new file** whose name starts with a later date, e.g. `20261205000100_gift_wrap.sql`. (Claude does this for you if you say "add a migration".)
- **Never** delete tables or columns that hold real data without a backup and a founders' agreement.
- Take a backup first (see `docs/backup-restore.md`).

**Steps**
1. Make the change and test it with `npm test` (the tests run the new migration on a fake database).
2. Find the last version already applied to the live database:
   ```bash
   cat supabase/APPLIED.txt
   ```
3. Build an update file containing **only the new migrations**:
   ```bash
   node scripts/make-database-sql.mjs --after 20261130000100
   ```
   Use the number from step 2. This writes `supabase/database.generated.sql`.
4. Open that file in Notepad, select all (`Ctrl + A`) and copy (`Ctrl + C`).
5. Go to Supabase → your project → **SQL Editor → New query**. Paste it, then click **Run**.
   - Success shows a line like `KINZA HQ database updated to 2026…`.
   - An error means **nothing changed**, because it's all or nothing. Copy the error to Claude.
6. Write the new version number (the script prints it) into `supabase/APPLIED.txt`.
7. Do the normal routine (section 3, step 5) to push the code.

**Order matters:** run the database update **before or together with** pushing the code. New screens may need the new database parts.

---

## 6. The website

The storefront lives in `Kinza Noir/kinza-noir-website`. It's a plain website, with no database and no logins. Orders go to WhatsApp.

**Change products, prices or photos**
1. Open `content/products.ts` and edit the name, price, sizes or colours. Each product is a block; copy a block to add a product.
2. Put photos in `content/images/` and refer to them in the product.
3. Put the real **WhatsApp number** in `content/site.ts` (it's still a placeholder: `910000000000`).
4. Check it with `npm run dev`, then use the routine to commit and push.

**First-time hosting (once)**
1. Create an **empty** repo on GitHub, e.g. `KINZA_NOIR_WEBSITE`. Don't tick "Add a README".
2. In the website folder:
   ```bash
   git remote add origin https://github.com/namesanas/KINZA_NOIR_WEBSITE.git
   git push -u origin main
   ```
3. In Cloudflare → **Workers & Pages → Create → Import a repository**, pick that repo.
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy` (the repo's `wrangler.jsonc` tells it to publish the `out` folder)
   - Variable: `NODE_VERSION` = `22`
4. After that, every push redeploys automatically.

---

## 7. Redeploying without a code change

Use this after changing a Cloudflare variable. Either:
- Cloudflare → project → **Deployments** → latest → **⋯ → Retry deployment**, or
- push an empty commit:
  ```bash
  git commit --allow-empty -m "Redeploy"
  git push
  ```

---

## 8. Using your own domain (`hq.kinzanoir.live`, `kinzanoir.live`)

The domain was bought at **name.com**, but the apps are hosted on **Cloudflare**. Cloudflare can only attach a domain it manages, so you move the domain's *DNS* to Cloudflare. You still own it at name.com and still pay renewals there.

1. Cloudflare dashboard → **Add a domain** → `kinzanoir.live` → **Free** plan.
2. Cloudflare scans your existing records. **Check that the Zoho email records are in the list**, otherwise email stops working:
   - `MX` → `mx.zoho.in`, `mx2.zoho.in`, `mx3.zoho.in` (copy the priority numbers exactly as name.com shows them)
   - `TXT` records containing `zoho` or `v=spf1` (SPF), and the `zmail._domainkey` (DKIM) record
   - Compare with name.com → **DNS records** and add any that are missing.
3. Cloudflare shows **two nameservers** (like `xxx.ns.cloudflare.com`). At name.com → your domain → **Nameservers** → replace the four `name.com` ones with Cloudflare's two.
4. Wait for Cloudflare to say **Active**. This usually takes 15 minutes to a few hours, and up to 24.
5. Attach the domain: Cloudflare → `kinza-hq` project → **Settings → Domains & Routes → Add → Custom domain** → `hq.kinzanoir.live`. (Do the same for the website with `kinzanoir.live` and `www.kinzanoir.live`.)
6. Tell Supabase about the new address: Authentication → **URL Configuration**:
   - Site URL: `https://hq.kinzanoir.live/reset-password`
   - Redirect URLs: add `https://hq.kinzanoir.live/**`
7. Test by signing in at https://hq.kinzanoir.live and sending a test email to a Zoho inbox.

---

## 9. Undo: something broke after a push

**Fastest: put the previous version back online.** Cloudflare → project → **Deployments** → find the last good one → **⋯ → Rollback**. The site is fixed in a minute, and you can then sort out the code calmly.

**Undo the code change:**
```bash
git log --oneline          # find the bad commit's code, e.g. 4f2a91c
git revert 4f2a91c         # makes a new commit that cancels it
git push
```
Never use `git push --force`. It can erase other people's work.

**Database:** you can't "undo" a database update by rolling back the app. Ask Claude for a *new* migration that reverses it, or restore from backup (`docs/backup-restore.md`).

---

## 10. Never do these

- ❌ Put the Supabase **service_role / secret key** anywhere in the code or in Cloudflare. Only the **anon / publishable** key belongs in the app.
- ❌ Commit `.env` files or passwords. `.gitignore` already blocks the common ones.
- ❌ Edit or delete old files in `supabase/migrations/`.
- ❌ Fix business numbers by editing the database directly. Use the correction tools inside HQ (reverse, adjust with reason, return).
- ❌ Run the **full** database file (`make-database-sql.mjs` without `--after`) on the live project again.
- ❌ `git push --force`.

---

## 11. Command cheat sheet

| Command | What it does |
|---|---|
| `git pull` | Get everyone's latest changes |
| `git status` | Show what you've changed |
| `git add -A` | Pick all changes for saving |
| `git commit -m "message"` | Save a version |
| `git push` | Upload to GitHub, which triggers Cloudflare deploy |
| `git log --oneline` | List saved versions |
| `npm install` | Install the project's libraries (after cloning, or when package.json changes) |
| `npm run dev:sandbox` | Run HQ locally with fake data |
| `npm run dev` | Run the website locally |
| `npm run typecheck` / `npm test` | HQ safety checks |
| `node scripts/make-database-sql.mjs --after <version>` | Build a database update file |
| `node scripts/make-guide-pdf.mjs` | Rebuild the user guide PDF |

---

## 12. Who to ask

- **Code and how-to:** Claude (open it in the project folder and describe what you want in plain words).
- **Accounts:** everything is under **kinzanoir.hq@gmail.com** (GitHub repo owner: `namesanas`). Keep a second founder able to get into that Gmail.
