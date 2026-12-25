# Local graphics (December 2026)

Independent implementations inspired by SUKUNA_MD's chartmake and colorpalette concepts, and CODY's local-tool command organization. No external implementation was copied. Reference commits: SUKUNA_MD 8dd3b71, CODY 1f857b4. X4R1S3/baileys a658277 (MIT, ESM v1.0.4) was reviewed for potential future rich-message experiments; it is not installed or used by these commands.

- `7grafico Jan=10 | Fev=25 | Mar=18`: 2–8 nonnegative values, up to 1,000,000, decimal dot or comma.
- `7paleta #3498DB`: five shades of a base color; or supply 2–6 hex colors.

Both commands render local ordinary PNG messages with the existing canvas dependency, text fallback on render failure, a shared single-render slot, and no outbound API requests. Existing commands and package manifests remain unchanged. Native WhatsApp rich delivery is not claimed.
