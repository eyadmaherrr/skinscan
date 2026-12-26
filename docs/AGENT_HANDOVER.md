# Agent handover — SkinScan (27 December 2026)

For the next agent (Claude Opus 5.6) picking up this repo. Written from the
repo at `5cf8172` and the knowledge base at `D:\DrMaher` on 2026-12-27.
Source code wins over anything here; fix this file when it drifts.

## 1. Read these first, in this order

1. `CLAUDE.md` → `AGENTS.md` (Next 16: read `node_modules/next/dist/docs/`
   before writing Next code).
2. `D:\DrMaher\00 - Start Here\Claude Operating Instructions.md` — the rules
   for every session (startup workflow, guardrails, finishing checklist).
3. `D:\DrMaher\03 - SkinScan AI\SkinScan AI.md`, then that folder's
   Architecture, Codebase Map, Business Rules, Integrations, Known Issues.
4. `D:\DrMaher\08 - Decisions and History\Work Queue.md` (rows WQ-18…WQ-36)
   and `Change Log.md` (newest first; every December SkinScan change is there
   with the owner's request quoted, what was verified and what was not).
5. In this repo, for the area you touch: `docs/ARCHITECTURE.md`,
   `docs/SCORING.md` (face engine), `docs/HAIR_ANALYSIS.md` and
   `docs/HAIR_AI.md` (hair), `docs/PRODUCT_SCAN.md` (product check),
   `docs/TESTING.md`, `docs/UX_RULES.md` (UI wording and layout rules).

## 2. Where things stand

| | State |
|---|---|
| Branch | `feature/face-scan-5.5` at `5cf8172`, **identical to `origin/main`** and to its own remote. Working tree clean. The branch name is historical: it now also carries all the hair and product-check work. |
| Local `main` | 7 commits behind `origin/main` — run `git fetch && git switch main && git pull` (or keep working here) before branching. |
| Other branches | `feature/hair-analysis` and `fix/design-system-ui` are fully merged into `origin/main` (safe to ignore). `v4` keeps the old engine 4.0 (SS-20, owner to decide whether to remove it from `main`). `vercel/*` remote branches are bot branches. |
| Production | https://skinscan.drmahermahmoud.com, Vercel project `skinscan`, deploys from `main`. Face engine **Dr Maher Vision AI v5.5** (methodology `5.5.0`, live since 2026-12-10). Hair engine `drmaher-hair-cv@1.2.0` (live since 2026-12-13, sped up 2026-12-15 with byte-identical output). |
| Local env | `.env.local` holds only `SKINSCAN_REQUIRE_AUTH` (checked 2026-12-27) — no `DATABASE_URL`, so local runs cannot touch the shared database. Hair pages that need the database don't work locally unless you add a **test** database; never point it at production without the owner's OK. |
| Tests | see §6 |

## 3. What the last sessions built (Dec 10–15, all on `main`, all live)

| Commit | What | Not verified at the time |
|---|---|---|
| 89cdddf, 381aada | Face engine 5.5: guided scan with three photos (front + two sides), ADR-023 | Real phone captures (WQ-36) |
| 60d8284, 096192b | Product check: more brands sold in Egypt by name (Open Beauty Facts brand list, Bobana, Raw African, Eva); Bobana barcodes | Real phones (WQ-21) |
| f7e52bf | Hair New report: **Take with microscope** (USB trichoscope as webcam) | Full save + analysis with a real sign-in |
| 2131e83 | Hair engine 1.1 tuned on 360 real microscope frames; focus meter, hints, 6-frame burst | Saving a burst photo |
| 6122122 | Hair engine 1.2 (grey hairs as one hair, focus on hair edges, ADR-026); plain-language patient report (`lib/hair/plain.ts`); Rosheta prescription pop-up signed with Dr. Maher's signature; clinic-account patient search; automatic account linking by verified phone (ADR-027) | Anything needing the database: signing, account search, linking |
| 9e3e469 | Hair report links open without a phone code (the link is the key) | Database or browser run |
| 5cf8172 | Hair engine 2.7–3× faster, output byte-identical (`tests/hair-raster.test.ts` pins each fast function to the plain one) | — |

### 2026-12-27: Dino-Lite, report review, hair engine 1.3

- The doctor must check every hair result before a report can be sent; "accept
  all" is gone, on the server too (`docs/HAIR_ANALYSIS.md` rule 8).
- New report screen: one result at a time beside its photo, note written from
  the kept results, last look before sending.
- Dino-Lite chosen by itself, dial number → millimetres (`lib/hair/scope-scale.ts`).
- Hair engine `1.3.0` (`docs/HAIR_AI.md`): flakes, false empty openings, two
  hairs drawn as one, false "0% thin".
- `scripts/capture-hair-session.mjs`: the 1000-photo session the owner offered.
- Checked: 263 tests including the database flow on a throwaway Postgres; the
  whole flow in a browser (EN desktop, AR phone) with a stand-in sign-in.
  Not checked: the live Dino-Lite in the browser, or a real sign-in.

## 4. Open work, most important first

None of this is in progress; pick only what the owner asks for.

1. **WQ-36 — check engine 5.5 on real phones** (iPhone Safari, Android
   Chrome; good/dim light, glasses, beard, smile). Watch the server log
   `sidesUsed` and `timeout` outcomes (SS-23, SS-26). Rollback plan in the
   Work Queue row (redeploy c08fa4d).
2. **WQ-33 — first real Hair test** with a staff account and a staff phone,
   end to end (create patient, microscope photos, analysis, Rosheta, send,
   patient opens the link). Production is set up; only the real test is left.
   The code delivery through the website is untested (SS-22).
3. **WQ-34 — evaluate the hair engine against doctor annotations** before
   anyone relies on its numbers (`docs/HAIR_AI.md` "Before clinical
   reliance"). Values stay doctor-reviewed proposals until then.
4. **WQ-21 / WQ-22 — product check** on real phones; licence question for the
   Egyptian pharmacy listing (SS-15, legal risk).
5. Smaller: WQ-18 (neutral-expression reference photos), WQ-19 (skin-tone
   uniformity, off), SS-20 (remove engine 4.0 code?), Q15 ("24 regions" copy
   vs 27 zones) — each needs an owner decision or data first.

## 5. Guardrails that matter here

- **Never** `prisma db push` / `prisma migrate` against the shared database;
  hair schema changes are additive SQL in `db/` (see
  `07 - Shared Systems/Database Infrastructure`).
- Hair touches the shared Postgres and the website (`/api/internal/hair-code`,
  Rosheta tables and signing). Changes there are cross-app: check
  `07 - Shared Systems/API and Data Contracts`. `lib/hair/rosheta.ts` and
  `components/hair/RoshetaSheet.tsx` are **copies** of website code — change
  both copies; a test pins the website's signing hash.
- Real microscope frames live in git-ignored `test-data/hair-scope/` — patient
  images, never commit, upload or quote them.
- Medical-adjacent rules: keep disclaimers, withheld-result wording and "no
  fabricated output" (`03 - SkinScan AI/Business Rules`). The hair report
  explains values but never calls one normal/abnormal.
- **Paymob is on hold** (owner, 2026-12-27): don't raise it, and don't touch
  the website's `/terms`, `/privacy` or `/shipping-policy` while Paymob
  reviews the live site.
- Commit and push only on the owner's OK. Commit titles are plain language
  for a non-developer ("Hair engine faster, same results"). The owner writes
  short requests; the Change Log quotes them — keep doing that.
- Never claim a test, build or deploy passed without quoting the command and
  its result; say plainly what was not checked.

## 6. Running and checking

```
npm run dev            # port 3000; .claude/launch.json has "skin-scan" on 3100
npm test               # tsx --test tests/*.test.ts
npm run typecheck      # tsc --noEmit
npm run lint
npx tsx scripts/evaluate-hair-real.ts   # hair engine on the local microscope frames (git-ignored)
npm run evaluate       # face engine, ~70 min
```

State on 2026-12-27 at `5cf8172`, run for this handover: `npm test` →
239 tests, 69 suites, 239 pass, 0 fail (69 s); `npx tsc --noEmit` → exit 0.
Lint was not run.

Known quirks:
- **Run `tests/hair-flow.test.ts` with a throwaway `TEST_DATABASE_URL`** after
  hair changes; three of its tests had been failing unnoticed.
- Without `TEST_DATABASE_URL` the hair database-flow tests don't touch a
  database (the reporter still counts them, 0 skipped), so 239/239 says
  nothing about the SQL paths.
- `tests/api.test.ts` has failed once in the full parallel run while passing
  11/11 alone (2026-12-11); rerun it alone before chasing it.
- Local `next build` fails on this machine downloading Google fonts (same on
  older `main`); Vercel builds pass. A one-off Montserrat fetch failure on
  Vercel was fixed by redeploying the same commit.

## 7. Drift found while writing this (fixed 2026-12-27)

- `03 - SkinScan AI/SkinScan AI.md` called Hair Analysis "uncommitted" and
  listed 190 tests; now says live, lists the current hair pages and 239 tests,
  verified at 5cf8172.
- `03 - SkinScan AI/Known Issues and Technical Debt.md` SS-29 called engine
  1.2 "uncommitted"; now main 6122122, live.
- `.env.example`, the README env table and `docs/TESTING.md` said the scan
  timeout default was 25 s; the code default is 35 000 ms (`lib/config.ts`)
  and has been since v3.0. Vercel `skinscan` doesn't set
  `SKIN_SCAN_TIMEOUT_MS` (checked 2026-12-27), so production uses 35 s.
