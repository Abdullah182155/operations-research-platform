# Logistics Operations Problem and Market Research

**Research date:** 12 December 2026

**Phase:** Research & Discovery

## Objective and questions

Understand daily dispatch and delivery-planning challenges relevant to a possible smart dispatch and route-optimization product. The review covers order assignment, route design, time windows, fleet and driver constraints, exceptions, and the people affected.

## Findings

| Problem | Who feels it | Current handling | Business impact / evidence |
|---|---|---|---|
| Assigning many orders to vehicles while respecting capacity, geography, working hours, and service times | Dispatchers, fleet managers, drivers | Dispatcher judgment, spreadsheets, maps, or route-planning software | This is a capacitated vehicle-routing problem; adding time windows makes feasibility and cost interact. A research survey describes the core constraints and notes that hard windows and limited fleet can make instances infeasible. [INFORMS VRPTW survey](https://pubsonline.informs.org/doi/abs/10.1287/trsc.1030.0056) |
| Order surges and daily variation in parcel volumes or destinations | Dispatchers, fleet managers, drivers | Fixed territories/routes may be retained and manually adjusted; exact practices vary by operator | A 2021 journal article reports that delivery zones are often fixed for weeks or months and that daily volume/address fluctuations may produce suboptimal routes and unequal driver workloads. It does not quantify costs or establish that all operators use this practice. Extra distance, overtime, missed windows, or planner effort in a specific target business are hypotheses to measure. [van Duin et al. (first published online 2020; issue 2021)](https://doi.org/10.1177/0361198120976062) |
| Promising and meeting delivery windows | Customer service, dispatch, recipients | Fixed territories, manual sequencing, buffers, or optimizer constraints | Narrow windows constrain route flexibility and can create waiting or lateness. OptimoRoute documents service-start versus full-duration window semantics and supports multiple windows. [OptimoRoute time-window guide](https://help.optimoroute.com/hc/en-us/articles/28143349194772-Set-up-time-windows) |
| Matching work to vehicle type, load, and driver availability | Dispatch, warehouse, drivers | Experience-based assignment and manual checks | Capacity or skill mismatch can leave work unserved, require extra trips, or create operational risk. Commercial products expose these as explicit constraints; OptimoRoute advertises vehicle-specific capacity and driver hours. [OptimoRoute features](https://optimoroute.com/features/) |
| Unexpected disruptions, newly arriving orders, or unavailable vehicles make a static plan stale | Dispatchers, drivers, customers | Reassignment, calls/chats, manual edits, or re-planning are plausible responses; actual procedures differ and require customer interviews | van Duin et al. describe incomplete information and real-time disturbances as operational challenges and evaluate a method that can respond to dynamically appearing parcels/vehicles. Their Delft evaluation is an agent-based simulation, not a field trial of live disruptions. Dispatcher hours, lateness, service failures, overtime, and cost impact for ORP's target customers remain hypotheses to validate. [van Duin et al. (first published online 2020; issue 2021)](https://doi.org/10.1177/0361198120976062) |
| Low visibility into execution and delivery status | Customer service, operations leads, recipients | Driver calls, spreadsheets, tracking portals, customer enquiries | Manual status collection interrupts dispatch and makes ETAs less reliable. Onfleet markets live tracking, ETA notifications, driver communications, and proof of delivery. [Onfleet pricing/features](https://onfleet.com/pricing) |
| Route and delivery costs vary with routing approach and operating context | Owners, operations managers, finance | Operators may use fixed territories, separate route planning, collaboration, or optimization; practices vary | In a Delft simulation based on 11 tours and 1,280 parcels, the proposed self-organizing method reduced vehicle distance and modeled operating cost by 18.1% versus the current method. A separate collaboration experiment replicated one operator's dataset three times and randomized addresses; in that simulated scenario, modeled cost per parcel fell from €0.26 to €0.19. These are **case-specific simulation results**, not observed savings in a deployed business or a forecast for ORP customers. The paper's table reports a −18.1% difference alongside €0.26 and €0.19 rounded values, which do not arithmetically reconcile; this report avoids quoting a percentage for that collaboration comparison. The article first appeared online in 2020 and was published in the journal's 2021 issue. [van Duin et al.](https://doi.org/10.1177/0361198120976062) |

## Who makes the decisions

Dispatchers and route planners typically make daily assignments and exception decisions. Fleet/transport managers own service, utilization, and cost performance; operations leaders or owners sponsor process changes, while IT/integration and finance may approve procurement. This role map is a working hypothesis for customer discovery, not a universal organization chart.

## Assessment and recommendation

The problem is real when a company combines meaningful daily stop volume with hard capacity, time-window, skill, or shift constraints and frequent exceptions. A route optimizer alone is unlikely to solve poor order data, inaccurate service times, disconnected systems, or weak execution feedback. Discovery should quantify baseline planner hours, distance, overtime, failed/late deliveries, vehicle utilization, and re-planning frequency for a specific operation.

**Assumptions and limitations:** Public vendor pages describe intended features, not neutral proof of outcomes. No primary interviews or company-specific operating data were available for this report. The Delft article's operational evidence comes from an agent-based simulation using a local network of 11 tours and 1,280 parcels; its collaboration scenario synthesizes three operators from one operator's dataset with randomized address coordinates. It is not evidence of a general savings rate. Disruption-related cost and service effects for ORP's target segment remain hypotheses until measured with customer data.

## Sources

- [INFORMS: Vehicle Routing Problem with Time Windows survey](https://pubsonline.informs.org/doi/abs/10.1287/trsc.1030.0056)
- [OptimoRoute: time windows](https://help.optimoroute.com/hc/en-us/articles/28143349194772-Set-up-time-windows)
- [OptimoRoute: features](https://optimoroute.com/features/)
- [ORTEC: route optimization](https://ortec.com/products/apps-and-services/route-optimization)
- [Onfleet: plans and features](https://onfleet.com/pricing)
- [van Duin et al., “Smart Method for Self-Organization in Last-Mile Parcel Delivery,” first published online 9 December 2020; issue published April 2021](https://doi.org/10.1177/0361198120976062)
