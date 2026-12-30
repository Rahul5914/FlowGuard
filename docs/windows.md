# Windows verification and demo

Use PowerShell in the extracted FlowGuard directory. Tested with Node 24.11.1
and Chrome 159. Close other TaskPilot and Builder previews first, since Vite
locks each preview to one running process per app.

```powershell
npm ci
npm ci --prefix flowguard
$env:FLOWGUARD_CHROMIUM_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm run flowguard
npm run verify
node scripts/site.mjs
```

The last command assembles a static site in `dist/site` from the two recorded
recovery runs. Review before.json and after.json before sharing. Use only the
bundled synthetic example. The comparison is a disclosed planted defect.
The page links to the working builder and fixed TaskPilot form. Only publish
the contents of dist/site if you want to make this demonstration public.
Use the included vercel.json rewrite for direct visits to project routes.
Playwright runs locally or in CI, never inside the public site.

## Changes

- Wait for fields to reappear during the stability check if a delayed form
  submission replaces the document. Preserve the step timeout.
- Give the isolated Git patch test the repository's LF policy, without
  changing global Git settings or relaxing byte-for-byte verification.
- Start the two test previews sequentially to retain cleanup handles.

The original Linux notes are historical. The Windows run used a scratch
copy of chainctl. Running the CLI on another computer requires installing
it separately. A real Chainguard PR and authentic Firedrill evidence are
still needed. No demonstration here is a Firedrill discovery.

## Observed Windows results

The aggregate verification recorded 22 passes, B2 failed on clipboard CRLF,
and F2 (hosted PR) did not run. The 110 portable tests passed in that run.
After the clipboard fix, all 50 repository tests passed in a separate run,
and all four type checks passed. The aggregate command was not repeated
after that final change. The static site was smoke-tested at 390 and 1366 px.

The original aggregate report is in windows-first-proof.md. If either suite
fails in a future verification, inspect .verify/portable-tests.log or
.verify/repository-tests.log. Keep these logs private.
