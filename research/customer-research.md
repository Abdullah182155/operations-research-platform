# Target Customer Research

**Research date:** 12 December 2026

**Phase:** Research & Discovery

## Objective and questions

Identify logistics and distribution customer types with meaningful dispatch complexity, their users and buyers, requirements, adoption barriers, and a testable initial segment.

## Potential customer segments

| Segment | Typical operational need | Fit and considerations |
|---|---|---|
| Local/regional parcel and courier firms | Dense daily stops, same-day changes, proof of delivery, customer ETAs | Strong route-planning need; integration with order intake and driver apps matters. |
| Food, beverage, grocery, and wholesale distributors | Recurring delivery territories, load/vehicle constraints, receiving windows, returns | Strong fit where loads and service windows bind; freshness and multi-trip rules may matter. |
| Retailers and e-commerce operators with own fleets | Store/customer delivery scheduling, visibility, branded updates | May need order-system integrations and scale with peaks. |
| Field-service and installation fleets | Appointment windows, skills, job durations, parts/vehicle fit | Adjacent use case; appointments and skills can dominate distance. |
| Large national carriers and 3PLs | Multi-depot, high-volume, contractual service and network planning | High value potential but complex integration, procurement, security, and deployment. |

“Small”, “medium”, and “large” have no single useful threshold across countries and business models. For discovery, classify by operational signals rather than headcount: daily stops, number of depots, fleet size, dispatchers, constraint density, dispatch cycle, and existing systems. A medium-sized initial account might have a dedicated dispatcher/team and a recurring multi-vehicle operation, but any numerical cutoff should be validated locally.

## Users, buyers, and requirements

- **Daily users:** dispatcher/route planner and drivers.
- **Operational owner:** fleet or transport manager, responsible for service and utilization.
- **Economic buyer:** owner, general manager, or operations director in smaller firms; procurement/IT/finance often join larger purchases.
- **Likely must-haves:** reliable feasibility for capacity and time windows; quick import and correction of orders; transparent exceptions; human edits/overrides; driver-ready plans; live progress and ETA; performance reporting; integrations or a practical CSV/API path; clear local support and predictable pricing.

These are research hypotheses derived from workflow and competitor feature sets; validate them in interviews and observed dispatch sessions.

## Adoption considerations

Potential blockers include subscription and implementation cost, inability to show measurable ROI, poor or inconsistent address/order data, integration effort, change management and driver acceptance, connectivity/device limitations, local map/traffic quality, trust in automated plans, and the risk of disrupting daily service. These are candidate barriers to test in interviews, not findings from our own customer research.

A Supply Chain Movement article dated **30 January 2026** reports that a joint ORTEC/JBF Consulting routing-and-scheduling survey found cost (57%) and limited internal resources (29%) among the cited barriers. The article describes respondents as professionals responsible for routing and scheduling and calls the report international, but does not state the number of completed responses or identify countries; it does list sector shares (retail/grocery 32%, food service/beverages 31%, wholesale/distribution 22%, manufacturing 15%). JBF's 22 January 2026 press release says its online survey was presented to more than 3,000 professionals, but does not identify that figure as completed responses or give a country breakdown. The press release also reports different barrier figures (cost 35%, operational complexity 25%, data issues 23%). Because the published summaries differ and full sampling details were not found, treat the Supply Chain Movement percentages as **article-reported directional evidence only**, not representative estimates. The fieldwork year is not verified, so no survey year is inferred from the article's publication date. [Supply Chain Movement article](https://www.supplychainmovement.com/gap-between-routing-and-planning-solutions-and-operational-reality/) [JBF Consulting press release](https://jbf-consulting.com/newsroom/ortec-and-jbf-consulting-unveil-2026-routing-scheduling-reality-check-survey-results/)

## Most promising initial segment (hypothesis)

Test regional distributors or courier operators with a recurring multi-vehicle route operation, a named dispatcher, and enough daily complexity that plans are still manually adjusted. This segment offers observable baseline metrics and repeated planning cycles while avoiding, initially, the procurement burden of national enterprise fleets. The exact vertical remains unproven: interview both courier and wholesale distribution operators before selecting one.

Suggested qualification questions: How many orders/stops and vehicles per day? How long does planning take? Which constraints cause manual overrides? What proportion is late, missed, or reattempted? What does an extra route or overtime hour cost? Which systems hold orders and vehicle/driver data? Who approves software spend? What evidence is required to trial?

## Conclusions, assumptions, and limitations

Customer discovery should test workflow, willingness to pay, integration readiness, and ROI using real historical orders. Do not treat “medium-sized” as a validated segment definition. Public web research does not establish addressable market size, local willingness to buy, or specific customer economics.

## Sources

- [Supply Chain Movement: routing adoption and implementation barriers, 30 January 2026](https://www.supplychainmovement.com/gap-between-routing-and-planning-solutions-and-operational-reality/)
- [JBF Consulting: ORTEC/JBF survey press release, 22 January 2026](https://jbf-consulting.com/newsroom/ortec-and-jbf-consulting-unveil-2026-routing-scheduling-reality-check-survey-results/)
- [European Labour Authority: land transport sector analysis](https://www.ela.europa.eu/sites/default/files/2025-06/Sector_analysis_on_land%20transport%E2%80%93Road_and_railway.pdf)
- [OptimoRoute feature set](https://optimoroute.com/features/)
- [Onfleet plans and customer workflow features](https://onfleet.com/pricing)
