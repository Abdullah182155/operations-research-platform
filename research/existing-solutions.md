# Existing Solutions and Market Alternatives

**Research date:** 12 December 2026

**Phase:** Research & Discovery

## Objective and questions

Compare how delivery and distribution businesses plan and execute routes today, including manual tools, specialist route planners, TMS products, dedicated dispatch software, and in-house optimization.

## Alternatives

| Approach | Capabilities | Advantages | Limitations / suitability for a mid-sized operator |
|---|---|---|---|
| Manual planning with spreadsheets, maps, calls, and dispatcher knowledge | Order lists, simple sorting, human assignment and exception handling | Often familiar and may use existing tools; preserves local knowledge. Whether it is cheaper overall depends on planner time and operational results. | As stop counts and interacting constraints grow, planners must check more combinations; whether this creates material time, distance, or service costs for a given company is a hypothesis to measure. Suitable at low volume/simple geography or as a fallback only if local metrics support it. |
| General-purpose mapping or basic route planner | Stop sequencing, directions, sometimes multiple routes; exact features vary by product | May be easy to adopt and useful for navigation or basic sequencing | Capacity, driver shifts, job duration, pickup-delivery precedence, and dispatch features are product- and plan-specific. Check each named tool's documentation rather than generalizing across this category. |
| Specialist vehicle-routing/dispatch optimizer | Multi-vehicle assignment, route sequence, operational constraints, driver apps, tracking and proof vary by product | Purpose-built for delivery; can automate repeated planning and help re-plan; SaaS tiers may suit smaller fleets | Coverage and usability vary; integration/data cleanup and staff adoption remain real work; sophisticated features may cost more. OptimoRoute, Routific, Onfleet, and ORTEC offer differentiated examples (see [competitor analysis](competitor-analysis.md)). |
| Transportation Management System (TMS) | Depending on product, may support transportation planning and execution, freight documents and settlement, carrier selection, shipment status, and business-system integration | Can coordinate a broader freight and transportation workflow; useful when carrier, freight-order, and settlement processes are central | Scope and deployment effort vary. Small-business evidence is limited; a 2025 Austrian thesis based on a literature review and seven expert interviews identifies master-data heterogeneity, interface work, limited resources, and user acceptance as recurring implementation barriers. Do not assume every TMS provides detailed local delivery dispatch or the same optimization depth. |
| In-house optimizer or custom planning system | Can match unique constraints, local data, and existing workflow | Tailored control; can integrate tightly; avoids forcing unusual processes into a standard product | Requires ongoing optimization, mapping, integration, product support, and operational ownership. Feasibility validation and maintenance can become costly. Suitable where unique scale or constraints justify sustained technical investment. |

## Evidence and interpretation

Vehicle routing with time windows formally combines assigning customers to routes, sequencing visits, and respecting vehicle capacity and service intervals. These interacting constraints explain why simple nearest-neighbor route order is not always a feasible dispatch plan. [INFORMS survey](https://pubsonline.informs.org/doi/abs/10.1287/trsc.1030.0056)

Modern specialist tools combine optimization with execution features. For example, Routific documents configurable capacity, time-window, and overtime flexibility, while Onfleet publishes task dispatch, tracking, communications, and proof-of-delivery features. [Routific optimization preferences](https://help.routific.com/en/articles/48-optimization-preferences) [Onfleet pricing and features](https://onfleet.com/pricing)

A TMS is best assessed as a broader transportation workflow system rather than assumed to be a last-mile route optimizer. SAP's current documentation, for example, describes planning, execution, freight settlement, freight-document management, and integration with other SAP business processes. A small-company implementation thesis identified data, interface, resource, and acceptance barriers from a literature review and seven expert interviews; this is a small qualitative study, not a universal implementation-cost estimate. [SAP TM documentation](https://help.sap.com/docs/r/61e246f4b34c4e1790d8b7651c0b40a8/latest/en-US/6486beeb38114fdc94261ef2829d5b03.html) [SME TMS implementation thesis](https://pure.unileoben.ac.at/en/publications/effiziente-transportlogistik-erfolgsfaktoren-und-h%C3%BCrden-bei-der-i/)

## Conclusion and recommendation

The relevant choice is often a layered stack: order/ERP/TMS systems provide shipment and business context; a specialist optimizer plans constrained routes; dispatch and driver tools execute the plan; planners handle exceptions. A mid-sized company should compare solutions using a real week of orders and measure planning effort, distance/time, constraint violations, late/failed stops, overtime, and exception response—not just a vendor demo score.

Start discovery by documenting the current tool chain and its boundaries. Determine whether the biggest unmet need is route mathematics, order-data quality, dispatch visibility, integration, or workflow adoption. The research does not establish that a new standalone platform is preferable to a module or integration in an existing TMS.

## Assumptions and limitations

Capabilities vary widely by vendor, license, geography, and configuration. This report does not compare named spreadsheet or TMS vendors comprehensively, test products, or estimate total cost of ownership. Category-level suitability assessments are analyst hypotheses for customer interviews; the TMS implementation barriers cited come from a small qualitative SME study and should not be generalized without further evidence.

## Sources

- [INFORMS: VRPTW survey](https://pubsonline.informs.org/doi/abs/10.1287/trsc.1030.0056)
- [Routific: optimization preferences](https://help.routific.com/en/articles/48-optimization-preferences)
- [Onfleet: pricing and features](https://onfleet.com/pricing)
- [SAP S/4HANA Cloud Public Edition Transportation Management documentation](https://help.sap.com/docs/r/61e246f4b34c4e1790d8b7651c0b40a8/latest/en-US/6486beeb38114fdc94261ef2829d5b03.html)
- [Montanuniversität Leoben: TMS implementation barriers in SMEs, 2025 (seven expert interviews)](https://pure.unileoben.ac.at/en/publications/effiziente-transportlogistik-erfolgsfaktoren-und-h%C3%BCrden-bei-der-i/)
