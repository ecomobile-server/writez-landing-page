# Writez landing page

Static HTML, CSS, and JavaScript with an interactive in-browser writing demo.

## Project structure

```
.github/workflows/deploy.yml   # GitHub Pages auto-deploy on push to main
docs/waitlist-apps-script.gs   # Reference Google Apps Script for the waitlist form (hosted on Google)
public/                        # Copied as-is into dist/ (CNAME, privacy.html, privacy.css, favicon.svg, .nojekyll, font-licenses/)
writing-fonts/                 # Self-hosted .woff2 fonts + faces.css
src/
  main.js                      # Entry point (styles, hero typing, scroll reveal, features)
  features/                    # Landing page features (publish-preview.js, waitlist.js)
  editor/                      # Writing workspace modules (plain, markdown, sanitize, toolbar, slash-menu, sidebar, dialogs)
  styles/                      # Modular CSS (tokens, base, landing, showcase, composer, markdown)
index.html                     # Vite entry HTML
```

## Development

Use Node.js 22.12+ and npm.

```sh
npm ci
npm run dev
```

## Static build

```sh
npm run build
npm run preview
```

## Deploy to GitHub Pages

1. Push the repository to GitHub on branch `main`.
2. Open **Settings → Pages** in your GitHub repository.
3. Under **Build and deployment → Source**, choose **GitHub Actions**.
4. Under **Custom domain**, enter `writez-web.ecomobile.vn` (matching `public/CNAME`) and point your DNS `CNAME` record for `writez-web.ecomobile.vn` to `<your-github-username>.github.io`.

Every push to `main` runs `.github/workflows/deploy.yml`, builds `dist/` with `npm run build` (`vite build --base=./`), and publishes it to GitHub Pages.
