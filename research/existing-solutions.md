# Existing Solutions and Market Alternatives

**Research date:** 7 December 2026  
**Phase:** Research & Discovery

## Objective and questions

Compare how delivery and distribution businesses plan and execute routes today, including manual tools, specialist route planners, TMS products, dedicated dispatch software, and in-house optimization.

## Alternatives

| Approach | Capabilities | Advantages | Limitations / suitability for a mid-sized operator |
|---|---|---|---|
| Manual planning with spreadsheets, maps, calls, and dispatcher knowledge | Order lists, simple sorting, human assignment and exception handling | Low initial software cost; familiar; flexible; preserves local knowledge | Planner time and consistency become limiting as stops/constraints grow; difficult to jointly reason about many vehicle, capacity, time-window, and shift constraints; weak execution visibility unless paired with other tools. Suitable at low volume/simple geography or as a fallback, but measure planning time and service outcomes before assuming it fails. |
| General-purpose mapping or basic route planner | Stop sequencing, directions, sometimes multiple routes | Easy to adopt; useful for driver navigation and simple route sequencing | May not model fleet capacity, driver shifts, job duration, pickup-delivery precedence, or dispatch execution. Verify the exact product and plan. |
| Specialist vehicle-routing/dispatch optimizer | Multi-vehicle assignment, route sequence, operational constraints, driver apps, tracking and proof vary by product | Purpose-built for delivery; can automate repeated planning and help re-plan; SaaS tiers may suit smaller fleets | Coverage and usability vary; integration/data cleanup and staff adoption remain real work; sophisticated features may cost more. OptimoRoute, Routific, Onfleet, and ORTEC offer differentiated examples (see [competitor analysis](competitor-analysis.md)). |
| Transportation Management System (TMS) | Commonly supports transport procurement/planning, shipment execution, freight costs, carrier coordination, visibility, and analytics, depending on vendor | Coordinates broader transport process and systems; useful for multi-carrier/freight operations | Can be broader and more implementation-intensive than a last-mile route planner; route optimization depth varies. Do not assume every TMS provides detailed local delivery dispatch. |
| In-house optimizer or custom planning system | Can match unique constraints, local data, and existing workflow | Tailored control; can integrate tightly; avoids forcing unusual processes into a standard product | Requires ongoing optimization, mapping, integration, product support, and operational ownership. Feasibility validation and maintenance can become costly. Suitable where unique scale or constraints justify sustained technical investment. |

## Evidence and interpretation

Vehicle routing with time windows formally combines assigning customers to routes, sequencing visits, and respecting vehicle capacity and service intervals. These interacting constraints explain why simple nearest-neighbor route order is not always a feasible dispatch plan. [INFORMS survey](https://pubsonline.informs.org/doi/abs/10.1287/trsc.1030.0056)

Modern specialist tools combine optimization with execution features. For example, Routific documents configurable capacity, time-window, and overtime flexibility, while Onfleet publishes task dispatch, tracking, communications, and proof-of-delivery features. [Routific optimization preferences](https://help.routific.com/en/articles/48-optimization-preferences) [Onfleet pricing and features](https://onfleet.com/pricing)

A TMS is best assessed as a broader transportation workflow system rather than assumed to be a route optimizer. Specific feature coverage depends on product and configuration; confirm planning granularity, carrier support, dispatch, and integration in vendor documentation. See [SAP Transportation Management documentation](https://help.sap.com/docs/SAP_S4HANA_ON-PREMISE/4ebec1b5e1d74f8e91a6f2c6a24cb59e/8f89c053b5a3e648e10000000a174cb4.html) for one major vendor’s product scope.

## Conclusion and recommendation

The relevant choice is often a layered stack: order/ERP/TMS systems provide shipment and business context; a specialist optimizer plans constrained routes; dispatch and driver tools execute the plan; planners handle exceptions. A mid-sized company should compare solutions using a real week of orders and measure planning effort, distance/time, constraint violations, late/failed stops, overtime, and exception response—not just a vendor demo score.

Start discovery by documenting the current tool chain and its boundaries. Determine whether the biggest unmet need is route mathematics, order-data quality, dispatch visibility, integration, or workflow adoption. The research does not establish that a new standalone platform is preferable to a module or integration in an existing TMS.

## Assumptions and limitations

Capabilities vary widely by vendor, license, geography, and configuration. This report does not compare named spreadsheet/TMS vendors comprehensively, test products, or estimate total cost of ownership. The suitability assessments are hypotheses for customer interviews.

## Sources

- [INFORMS: VRPTW survey](https://pubsonline.informs.org/doi/abs/10.1287/trsc.1030.0056)
- [Routific: optimization preferences](https://help.routific.com/en/articles/48-optimization-preferences)
- [Onfleet: pricing and features](https://onfleet.com/pricing)
- [SAP Transportation Management documentation](https://help.sap.com/docs/SAP_S4HANA_ON-PREMISE/4ebec1b5e1d74f8e91a6f2c6a24cb59e/8f89c053b5a3e648e10000000a174cb4.html)
