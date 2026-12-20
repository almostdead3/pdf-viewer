// Rewrites newer CSS (nesting, inset, light-dark, :is) into older CSS that
// Android System WebView 64+ understands. Usage: node lower-css.cjs in.css out.css
const lightningcss = require("lightningcss");
const fs = require("fs");
const [, , input, output] = process.argv;
const result = lightningcss.transform({
  filename: input,
  code: fs.readFileSync(input),
  targets: { chrome: 64 << 16 },
  errorRecovery: true,
});
fs.writeFileSync(output, result.code);
