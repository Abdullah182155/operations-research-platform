# Logistics Operations Problem and Market Research

**Research date:** 7 December 2026  
**Phase:** Research & Discovery

## Objective and questions

Understand daily dispatch and delivery-planning challenges relevant to a possible smart dispatch and route-optimization product. The review covers order assignment, route design, time windows, fleet and driver constraints, exceptions, and the people affected.

## Findings

| Problem | Who feels it | Current handling | Business impact / evidence |
|---|---|---|---|
| Assigning many orders to vehicles while respecting capacity, geography, working hours, and service times | Dispatchers, fleet managers, drivers | Dispatcher judgment, spreadsheets, maps, or route-planning software | This is a capacitated vehicle-routing problem; adding time windows makes feasibility and cost interact. A research survey describes the core constraints and notes that hard windows and limited fleet can make instances infeasible. [INFORMS VRPTW survey](https://pubsonline.informs.org/doi/abs/10.1287/trsc.1030.0056) |
| Promising and meeting delivery windows | Customer service, dispatch, recipients | Fixed territories, manual sequencing, buffers, or optimizer constraints | Narrow windows constrain route flexibility and can create waiting or lateness. OptimoRoute documents service-start versus full-duration window semantics and supports multiple windows. [OptimoRoute time-window guide](https://help.optimoroute.com/hc/en-us/articles/28143349194772-Set-up-time-windows) |
| Matching work to vehicle type, load, and driver availability | Dispatch, warehouse, drivers | Experience-based assignment and manual checks | Capacity or skill mismatch can leave work unserved, require extra trips, or create operational risk. Commercial products expose these as explicit constraints; OptimoRoute advertises vehicle-specific capacity and driver hours. [OptimoRoute features](https://optimoroute.com/features/) |
| Static plans become stale after traffic, absence, new orders, failed delivery, or vehicle issues | Dispatchers, drivers, customers | Calls, chat, manual route edits, or re-planning | Re-planning consumes scarce dispatcher time and can propagate delays. ORTEC advertises dynamic route adjustment using real-time information; this is a vendor capability claim, not independent performance evidence. [ORTEC route optimization](https://ortec.com/products/apps-and-services/route-optimization) |
| Low visibility into execution and delivery status | Customer service, operations leads, recipients | Driver calls, spreadsheets, tracking portals, customer enquiries | Manual status collection interrupts dispatch and makes ETAs less reliable. Onfleet markets live tracking, ETA notifications, driver communications, and proof of delivery. [Onfleet pricing/features](https://onfleet.com/pricing) |
| Cost and planner capacity rise with volume and complexity | Owners, operations managers, finance | Add planners/drivers, overtime, outsourced capacity, or accept service degradation | A peer-reviewed case study reports a reduction in cost per parcel from €0.26 to €0.19 for its specific method and case. Treat this as context-specific evidence, not a general savings forecast. [Case study](https://doi.org/10.1177/0361198120976062) |

## Who makes the decisions

Dispatchers and route planners typically make daily assignments and exception decisions. Fleet/transport managers own service, utilization, and cost performance; operations leaders or owners sponsor process changes, while IT/integration and finance may approve procurement. This role map is a working hypothesis for customer discovery, not a universal organization chart.

## Assessment and recommendation

The problem is real when a company combines meaningful daily stop volume with hard capacity, time-window, skill, or shift constraints and frequent exceptions. A route optimizer alone is unlikely to solve poor order data, inaccurate service times, disconnected systems, or weak execution feedback. Discovery should quantify baseline planner hours, distance, overtime, failed/late deliveries, vehicle utilization, and re-planning frequency for a specific operation.

**Assumptions and limitations:** Public vendor pages describe intended features, not neutral proof of outcomes. No primary interviews or company-specific operating data were available for this report. The case study is a single setting and is not a forecast.

## Sources

- [INFORMS: Vehicle Routing Problem with Time Windows survey](https://pubsonline.informs.org/doi/abs/10.1287/trsc.1030.0056)
- [OptimoRoute: time windows](https://help.optimoroute.com/hc/en-us/articles/28143349194772-Set-up-time-windows)
- [OptimoRoute: features](https://optimoroute.com/features/)
- [ORTEC: route optimization](https://ortec.com/products/apps-and-services/route-optimization)
- [Onfleet: plans and features](https://onfleet.com/pricing)
- [Transportation Research Record case study](https://doi.org/10.1177/0361198120976062)
