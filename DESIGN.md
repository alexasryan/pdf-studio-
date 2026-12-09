# Functional reference: Smallpdf

Reviewed 2026-12-09: https://smallpdf.com/ru/organize-pdf
Inspected official workflow illustration: https://s.smallpdf.com/static/cms/f/102628/1382x784/86bac74c00/organize.png

Observed: persistent tool categories, a canvas of document thumbnails, page actions, adding files, drag reordering and a distinct finish action. The public page describes moving, copying, rotating and deleting pages, followed by download or another tool. Authenticated editor behavior and mobile gestures were not tested.

Implementation: reuse the existing theme tokens, typography and visual styling. Add a compact category rail; open PDF tools in thumbnail mode; open a specific page by clicking its card; keep settings contextual. Drag reordering supplements keyboard-friendly move buttons. Non-PDF source previews start at a compact scale and offer explicit enlargement. Keep existing bounded rendering and export quality. No proprietary scripts, accounts, assets or Smallpdf branding are copied into the product.
