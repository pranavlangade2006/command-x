const { execFileSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { resolve } = require('node:path');
const assert = require('node:assert/strict');

function readPdf(bytes, label) {
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
  const local = resolve('.local/aar-python', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const python = existsSync(local) ? local : process.platform === 'win32' ? 'python' : 'python3';
  const result = execFileSync(python, ['-I', '-c', `
import io, json, sys
from pypdf import PdfReader
import pypdfium2 as pdfium
raw = sys.stdin.buffer.read()
reader = PdfReader(io.BytesIO(raw), strict=True)
pages = [page.extract_text() for page in reader.pages]
doc = pdfium.PdfDocument(raw)
assert len(doc) == len(pages) > 0
for i, page in enumerate(doc):
    bitmap = page.render(scale=1.25)
    if sys.argv[1]:
        bitmap.to_pil().save('.local/' + sys.argv[1] + '-' + str(i+1) + '.png')
print(json.dumps(pages))
`, process.env.CX_VISUAL_CHECK ? label : ''], { input: bytes, windowsHide: true, encoding: 'utf8' });
  const pages = JSON.parse(result);
  pages.forEach((s, i) => {
    assert.ok(s.includes('COMMAND-X') && s.includes('Page ' + (i + 1)));
    assert.ok(s.split('Page ' + (i + 1)).at(-1).trim().length > 0, 'empty body on page ' + (i + 1));
  });
  return pages;
}
module.exports = { readPdf };
