# Data dictionary

| Term | Meaning |
| --- | --- |
| Canonical product | Stable retailer style inside a brand. A market-specific row uses the same canonical style across markets. Color observations have separate keys and source evidence. |
| Shell percentage | Percentage of a reported main component. Release eligibility requires unique verified fiber IDs and a 100% vector. Recycled percentage remains a separate source observation. |
| Fiber and fabric taxonomy | A fiber ID names a constituent. Plain, twill and satin describe weaves. Knitting construction, pile, surface patterns, motifs and finishes describe different axes. |
| Knitting units | GSM is g/m². Stitch length is mm. Yarn linear density is tex. Diameter is inches. Gauge is needles per inch. Tightness factor is supplied by the study as a derived value. |
| Unknown field | `null` for missing technical measurements, unverified composition, unreported year or perfume layer. A known empty list retains its own meaning. |
| Source and import version | Publisher version or commit. The catalogue key pins normalized bytes. Fields for rights, attribution, URL and observed date document provenance. |
| Graph occurrence | Number of distinct perfumes with a note in any reported pyramid layer. A pair occurs at most once in a perfume. Edge weight is pair count divided by the number of perfumes containing either note. |
| Fresh and expired forecast | `freshUntil` controls serving. `expiresAt` controls retention. Both are checked on read because TTL cleanup is asynchronous. |
| Inspection coordinates | Rectangles use pixel coordinates. The existing input contract carries pixel-to-mm calibration and roll segment sizes in mm. Profile curves use exact inch conversions. |

Technical measurements require a documented method and context. Each normalized value remains traceable to its source observation.
