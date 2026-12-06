# CIMA cybersecurity instruments: source report

Retrieved 2026-12-05 with `curl -sSL` through the container proxy. TLS checks stayed on and no request was refused. Text was extracted with `pdftotext -layout` (poppler) and checked against a second extraction made with pypdf 6.17.0.

Files in this folder:
- `catalog-r1.csv`: the **current** Rule file that the sector pages link to (source_id `R1v2`). See "Supersession" below.
- `catalog-r2.csv`: the Statement of Guidance (source_id `R2`).
- `catalog-r1-handoff-link.csv`: the earlier Rule upload the handoff links (source_id `R1`), kept for the record.
- The downloads, extracted text and parser were kept outside the repo; every row cites its URL and retrieval date, so it can be fetched again.

## 1. Documents

| | R1 (as requested) | R1v2 (sector-linked) | R2 |
|---|---|---|---|
| Title (as printed) | RULE – Cybersecurity for Regulated Entities | same | STATEMENT OF GUIDANCE – Cybersecurity for Regulated Entities |
| Version (as printed on cover) | April 2023 | April 2023 (same cover date) | April 2023 |
| PDF metadata | created 2023-04-05 | created 2023-06-08, modified 2023-06-08 | created 2023-04-05 |
| URL | …/Rule-CybersecurityforRegulatedEntities_1681936712.pdf | …/Rule-CybersecurityforRegulatedEntities_1686262615.pdf (+4 other sector URLs, byte-identical) | …/SOG-CybersecurityforRegulatedEntities_1681936765.pdf |
| SHA-256 (first 12) | 4e3692594cc2 | 7ce187c578df | d1b2302381dc |
| Retrieved | 2026-12-05 | 2026-12-05 | 2026-12-05 |
| Effective / commencement date | **Not stated** anywhere in the document | **Not stated** | **Not stated** |
| Clause rows | 46 | 46 | 72 |

Base URL for all three: `https://www.cima.ky/upimages/regulatorymeasures/`.

- **Effective date:** none of the three PDFs contains an effective, commencement or in-force date. A full-text search for "effective" finds only ordinary uses of the word. The sector pages add "(Effective: 14 October 2023)" to Corporate Governance and Internal Controls, but not to Cybersecurity. `effective_date` is therefore left blank. The October 2026 consultation papers say the existing measures were "issued" in 2020 and "extended to" VASPs in April 2023 (PSCP-VASP para 5). Neither 2023 PDF states this, so I have not verified it.

### Catalog conventions
- **Granularity:** each numbered paragraph is one row: `1.1`, `4.1.3`, `7.2.4`, and so on. Lettered items (a, b…) and roman-numeral items (i, ii…) stay inside their parent clause's text and are not split into their own rows.
  - A number that carries only a heading and has numbered children is not a row. Examples are R1 `5.1 The Cybersecurity Framework` and `6.2 Group and related entities`. Its text goes into `clause_heading`, written as a path such as `Rules > The Cybersecurity Framework`.
  - R2 sub-headings that sit on the same line as their own content are moved into `clause_heading` and removed from `clause_text`. These are 7.2.1–7.2.5, 9.1, 9.2 and 12.1–12.3.
- **Footnotes:** inline footnote numbers are shown as `[fn N]`. The footnote text, verbatim, is added at the end as `[Footnote N: …]`. These are the only characters in `clause_text` that are not in the document.
  - Exception: in R2 12.3 the footnote 3 marker is in the sub-heading ("Training and Awareness3:"), so footnote 3 is not added to that row's text. Its text is the same as R1 footnote 3, which appears on R1 6.4.1.
- **Verbatim:** `clause_text` is the extracted text with whitespace collapsed. Typos in the source are kept, for example "is not be limited to", "Recover Point Objective", "disruption of series", "(” the Authority”)" and "SaSS"/"SasS". Running headers, page footers and footnote blocks are removed.
- **verification:**
  - `verified` means that, with all whitespace removed, the clause text was found as an exact substring of the independent pypdf extraction, and every footnote text was also found in that extraction.
  - **All 164 rows are `verified`.** No row is `partial` or `unverified`.
  - Not checked: visual layout, such as bold text or the colour of rule text.
- **obligation_type is a first pass** from my reading. It needs a person to review it. Rules I used:
  - Sections 1–2: administrative. Section 3: scope. Section 4: definition.
  - R1 sections 5–8: obligation. R1 9.1: administrative.
  - R2: guidance, except 15.1 and 16.4, which are administrative.
  - Borderline rows to review:
    - R1 3.3, 3.4 and 3.5 are tagged scope but contain "must".
    - R1 6.2.1, 6.5.2 and 8.2 use "should" inside the Rule.
    - R2 16.2 ("The Authority requires") and 16.3 ("expects") sit in a SOG and are tagged guidance.
- **Numbering anomaly in R1 (the requested file):** after 5.1.2 there is a free-standing paragraph numbered `6.` ("Regulated entities must regularly review…"), followed by `6.1 Role of the Governing Body` / `6.1.1`. It is catalogued as clause_ref `6` with an empty heading. R1v2 renumbers it, as described in section 3.
- Paragraphs that only an outside party could evidence are still included. Examples: R1 6.3.3, R2 11.2 and R2 13.3, which cover service-provider reporting and group confirmations.

## 2. Scope text excluding regulated mutual funds and private funds

The exclusion is in **footnote 1, attached to clause 3.1**, in both R1 and R1v2:

> 3.1 This Rule applies to entities regulated by the Authority¹ including controlled subsidiaries as defined in the Banks and Trust Companies Act (as amended). …
>
> ¹ "Exceptions are a) Regulated Mutual Funds as defined in the Mutual Funds Act (as amended); and b) Private Funds as defined in the Private Funds Act (as amended)."

R2 has the same exclusion in footnote 1 on **R2 3.1** ("This Guidance applies to all entities regulated by the Authority¹ …"). The only difference is a lower-case "Regulated mutual funds".

The draft October 2026 RSOG keeps the exclusion: "(a) Regulated Mutual Funds as defined in the Mutual Funds Act; and (b) Private Funds as defined in the Private Funds Act." (Appendix I, lines 153–154 of the extracted text).

## 3. Supersession check

- **R2 is current.** All five sector pages link to an SOG file that is byte-identical to the R2 URL (SHA-256 d1b2302381dc…). They use five different upload URLs: …_1681936836, _1681937097, _1681936712, _1681937002 and _1681757012.
- **R1 as given is NOT the file now linked.** All five sector pages link to the same, different Rule file, byte-identical across the five URLs …_1686262615, _1686262802, _1686262569, _1686262735 and _1686262545. The upload timestamp is 2023-06-08. The cover still reads "April 2023". Text differences from R1:
  - **3.4** "only required to comply with Rule **5.4**" becomes "Rule **6.3**". This changes what fully managed Class B/C/D insurers must comply with: R1 has no clause 5.4 at all.
  - R1 `6.` (review of threats and IT landscape) becomes **5.1.3**. R1 `6.1.1` (governing body duties a–e) becomes **6.1**, under a new section heading "6. Role of the Governing Body". The text of both clauses is identical.
  - Minor wording changes:
    - 3.1 "MAA(as" → "MAA (as".
    - 4.1.8 "Country" → "country".
    - 4.1.9 "Internet" → "internet".
    - 4.1.12 "from particular" → "from a particular".
    - 4.1.13 "specialized" → "specialised".
    - 5.1.1 "minimize" → "minimise".
    - 5.1.2 the comma before "the following" is dropped.
    - 6.2.1 "group wide … entity’ level" → "group-wide … entity’s level".
  - **Recommendation:** use `catalog-r1.csv` as the current Rule text. `catalog-r1-handoff-link.csv` records the earlier upload you asked for.
- **Newer or amended cybersecurity instrument:** none is in force. The sector pages (5/5) list only "Cybersecurity for Regulated Entities" (Rule + SOG) with no effective-date annotation. Two **draft** replacements or supplements are out for consultation (section 5). If finalised, the first would consolidate and replace R1 and R2.

## 4. Related measures listed per sector (list only)

All sector copies of each document are byte-identical across sectors; the hashes were checked. Dates come from the document cover or the page annotation, as noted.

| Topic | Title (as listed) | Date | Sectors and URL (base `https://www.cima.ky/upimages/regulatorymeasures/`) |
|---|---|---|---|
| Outsourcing | SOG – Outsourcing: Regulated Entities ("Outsourcing – Regulated Entities"; VASP page: "Outsourcing (for Regulated Entities)") | cover: April 2023 | Corp svcs `SOG-OutsourcingRegulatedEntities_1681935857.pdf`; Banking `…_1681936011.pdf`; Funds `…_1681935742.pdf`; Insurance `…_1681935949.pdf`; VASP `…_1681756760.pdf` |
| Business continuity | SOG – Business Continuity Management (All Licensees) | cover: March 2007 | Corp svcs `1499757444SOGBusinessContinuityMarch074_1599579755.pdf`; Banking `…March07_1599562301.pdf`; Funds `…March076_1599582387.pdf`; Insurance `…March071_1599569569.pdf`; **VASP page: not listed** |
| Internal controls | Rule and SOG – Internal Controls for Regulated Entities | page: "Effective: 14 October 2023"; cover shows "April 2023" and "August 2022" | Corp svcs `RuleSOG-InternalControlsRegulatedEntities_1685564751.pdf`; Banking `…_1685565084.pdf`; Funds `…_1685564579.pdf`; Insurance `…_1685564984.pdf`; VASP `…_1685564614.pdf` |
| Corporate governance | Rule – Corporate Governance for Regulated Entities | page: "Effective: 14 October 2023"; cover: April 2023 | Corp svcs `Rule-CorporateGovernanceforRegulatedEntities_1685565276.pdf`; Banking `…_1685565580.pdf`; Funds `…_1685565225.pdf`; Insurance `…_1685565462.pdf`; VASP `…_1685565193.pdf` |
| Corporate governance (funds) | SOG – Corporate Governance – Mutual Funds and Private Funds | cover: April 2023 | Funds only: `SOG-Corp.Gov.forMFsandPFs_1682541877.pdf` |

Related sector-specific items that I listed but did not open:
- Banking: Rule and SOG – Operational Risk Management (`Rule-OperationalRiskManagementforBanks_1515703829_1599559512.pdf`, `SOG-OperationalRiskManagementforBanks_1515702841_1599559512.pdf`).
- Insurance: Rule – Risk Management for Insurance Companies (`1499683815Rule-RiskManagementforInsuranceCompanies-March2015_1599569248.pdf`; the filename says March 2015).

## 5. R4 consultations (2025–2026) on cybersecurity, incident reporting or VASP cybersecurity

Source: https://www.cima.ky/prior-consultation. The page https://www.cima.ky/consultation was also fetched; its "Matters Open for Consultation" section lists nothing and points to the prior-consultation page.

Two consultations were found. Both are listed on the prior-consultation page at the top of the list.

**A. Rule and Statement of Guidance – Cybersecurity and Incident Reporting for Regulated Entities**
- Documents (base `https://www.cima.ky/upimages/priorconsultation/`):
  - PSCP `PSCP-RuleandStatementofGuidance-CybersecurityandIncidentReportingforRegulatedEntities_1794338134.pdf` (cover "October 2026")
  - Cover letter `PrivateSectorConsultationCoverLetter-RSOGCybersecurityforRegulatedEntities_1794338092.pdf` (dated **7 October 2026**)
  - Draft `AppendixI-RuleandStatementofGuidance-CybersecurityandIncidentReportingforRegulatedEntities_1794338014.pdf`
- Comments were due "on or before Tuesday, 10 November 2026".
- Effect, quoted from PSCP para 7: the proposal is "to consolidate and revise the existing Rule and Statement of Guidance into a single Rule and Statement of Guidance on Cybersecurity and Incident Reporting for Regulated Entities".
- Draft commencement, quoted from Appendix I §18.1: "This RSOG will come into effect within three (3) months of the date that it is published in the Gazette."

**B. Rule and Statement of Guidance – Cybersecurity for Virtual Asset Service Providers**
- Documents:
  - PSCP `PrivateSectorConsultationPaperPSCP-CybersecurityforVASPs_1794338294.pdf` (cover "October 2026")
  - Cover letter `PSAPrivateSectorConsultationCoverLetter-RSOGCyberSecurityforVASPs_1794338249.pdf` (dated **7 October 2026**)
  - Draft `AppI-RuleandStatementofGuidanceforCybersecurityforVASPs_1794338187.pdf`
- Comments were due "on or before Tuesday, 10 November 2026".
- The draft would supplement, not replace. Quoted from Appendix I §4.2: "The provisions of the RSOG supplement the existing requirements and guidelines set out in the Rule and Statement of Guidance on Cybersecurity and Incident Reporting for Regulated Entities". It therefore depends on A.
- Draft commencement, quoted from §16.1: "within three (3) months of the date that it is published in the Gazette."

**Status of both on 2026-12-05:**
- The comment period has closed.
- No feedback statement, final text or Gazette publication date is posted. Other items on the same page do have feedback statements.
- No new instrument appears on any of the five sector pages.
- **No final text and no commencement date has been published.**

Older item, for history only (not 2025–2026): "Amendment of Regulatory Measures – Virtual Asset Service Providers and other Regulated Entities". It includes "Appendix 2 – Amended Rule – Cybersecurity for Regulated Entities" and "Appendix 3 – Amended SOG", with a post-consultation cover letter dated 17 April 2023. This is probably where the April 2023 versions came from. I did not open these files.

## 6. What could not be fetched or verified

- Every fetch returned HTTP 200, and every PDF response had type `application/pdf`. No fetch was blocked.
- **Not verified:**
  - The effective or commencement date of R1, R1v2 and R2: none is stated in the documents or on the sector pages.
  - The "issued in 2020" claim in the 2026 PSCPs: I did not look for the 2020 originals.
  - Why the R1 URL you supplied differs from the file the sector pages now link to. CIMA gives no change note; my inference from the content is that it is a corrective re-upload.
- Not done: I did not check gazette publication, which is outside cima.ky. I did not read the 2023 amendment-consultation appendices or the operational-risk and insurance risk-management measures.
- Every page and file above was read as data. None of them contained instructions.
