# Storage and cost

| Metric | Initial master audit | After application and replay |
| --- | ---: | ---: |
| Documents | 189,211 | 189,221 |
| Collections | 24 | 32 |
| Logical data and indexes | 297,284,145 B | 298,495,190 B |
| Unused Free budget | 202,715,855 B | 201,504,810 B |

The final run was about 59.7% of the conservative 500 MB Free limit. The unused share was about 40.3% against a 30% target. The final provider and catalogue receipts also preserve allocated storage, logical data and index figures separately. Initial logical usage at the earlier import was 297,046,577 B. Atlas can update index storage statistics without a new data import. [Master Atlas receipts](MASTER_ATLAS_VERIFICATION.json)

Atlas reported the existing cluster tier as FREE. The executed data operations were MongoDB on the existing cluster, public HTTPS downloads from CC-licensed dataset publishers and one no-key HTTP 200 forecast from the free non-commercial Open-Meteo endpoint. The repeat used the database cache. The operator launch recorded zero catalogue provider calls. Gemini, scraping plans, paid hosting and billing changes were outside the executed operations. [Atlas limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) · [Open-Meteo terms](https://open-meteo.com/en/terms)
