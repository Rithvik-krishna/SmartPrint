# SMARTPRINT
## Product Requirements Document (PRD)

**Version:** 2.0  
**Product Category:** Multi-tenant SaaS / Printing Shop Management  
**Product Status:** Pre-development  
**Initial Target Market:** India  
**Initial Desktop Platform:** Windows  
**Customer Platform:** Mobile-first web application  
**Shopkeeper Platform:** Desktop-first web dashboard  
**Desktop Integration:** Local printer monitoring application  
**Payment Model:** Pay at counter (Cash / UPI)  
**Core Principle:** Digitize the complete printing workflow without requiring shops to replace their existing printers or pay online transaction fees.

---

# 1. PRODUCT VISION

## 1.1 Overview

SmartPrint is a QR-based printing management platform designed to modernize traditional photocopy shops, printing centres, college printing shops and document service businesses.

It allows customers to scan a QR code displayed at a shop, upload documents, select printing preferences, view the estimated price and submit an order without standing in a queue or communicating every requirement to the shopkeeper.

The shopkeeper receives the order through a centralized dashboard, where all customer orders are organized into a print queue.

The dashboard also monitors all printers connected to the shop's computer or network, showing which printers are online, idle, printing, busy or offline.

The shopkeeper can select the most suitable printer for every order, open the native printing interface, confirm the print job and hand over the completed documents.

**Payment is collected directly at the shop counter after the customer receives the printed documents.** The platform does not process online payments or charge payment gateway transaction fees.

## 1.2 Product Philosophy

The product should automate administrative work while keeping the shopkeeper in control of physical printing operations.

The platform automates:
- Customer order submission.
- Document collection.
- Printing preference capture.
- Price calculation.
- Queue management.
- Printer monitoring.
- Printer availability visibility.
- Order tracking.
- Payment collection records.
- Business analytics.

The shopkeeper controls:
- Which order to process.
- Which printer to use.
- When to authorize printing.
- Whether a job needs to be retried.
- When the customer receives the documents.
- Whether payment has actually been collected.

---

# 2. PROBLEM STATEMENT

Traditional printing shops depend on manual processes that create unnecessary operational overhead.

## Customer Problems

- Customers must wait at the counter to submit documents.
- Documents are sent through WhatsApp, email or USB drives.
- Printing preferences must be communicated verbally.
- Customers cannot easily see their position in the queue.
- Customers have no convenient way to check order progress.
- Customers may have to wait while the shopkeeper processes earlier orders.

## Shopkeeper Problems

- Multiple customer documents are difficult to organize.
- Orders can get mixed up.
- Manual pricing consumes time.
- Printing instructions can be misunderstood.
- Multiple printers are not utilized efficiently.
- Idle printers remain unused while another printer has a large queue.
- There is no centralized printer availability dashboard.
- Payment and daily revenue records are often maintained manually.
- It is difficult to identify which orders are completed but unpaid.

## Proposed Solution

SmartPrint connects customer document submission, shop operations and printer management through one platform.

Customers submit their orders digitally. Shopkeepers process them through a centralized print queue and select the appropriate printer based on compatibility and availability.

Once documents are printed and handed over, the customer pays at the counter through cash or direct UPI transfer.

---

# 3. PRODUCT OBJECTIVES

## Primary Objectives

1. Eliminate manual document submission.
2. Reduce customer waiting time.
3. Make printing orders easier to organize.
4. Provide a real-time overview of all shop printers.
5. Improve utilization of idle printers.
6. Allow manual printer selection for every print job.
7. Use existing operating system printer drivers.
8. Avoid proprietary printer-driver development.
9. Remove online payment gateway fees from the customer workflow.
10. Provide transparent pricing before order submission.
11. Track completed orders and counter payments separately.
12. Provide shop owners with useful operational and financial analytics.

## Key Success Metrics

| Metric | Initial target |
|---|---|
| Customer order submission | Under 60 seconds for a typical document |
| Customer registration | Not required |
| Order creation latency | Under 3 seconds, excluding upload |
| Printer telemetry refresh | 5–10 seconds where supported |
| Duplicate order creation | Zero unintended duplicates |
| Queue organization | FIFO by default |
| Printer assignment | Manual authorization |
| Payment processing | 100% recorded at counter |
| Printer utilization | Measurable per device |
| Document access | Restricted to authorized shop personnel |

These are product targets that should be validated during pilot deployments.

---

# 4. USER ROLES

## 4.1 Customer

A customer uses the shop's QR code to submit a printing order.

Capabilities:
- Open the shop's digital storefront.
- Upload documents.
- Preview documents.
- Configure printing preferences.
- View estimated prices.
- Submit an order without paying online.
- Receive an order number.
- Track printing status.
- Receive collection confirmation.

Customer registration should not be mandatory for the MVP.

## 4.2 Shopkeeper / Operator

The operator processes customer orders.

Capabilities:
- View incoming orders.
- Review uploaded documents.
- View customer printing preferences.
- Access the print queue.
- Monitor printer availability.
- Select printers.
- Initiate printing.
- Skip or hold orders.
- Retry failed print jobs.
- Mark documents ready for collection.
- Confirm customer collection.
- Record cash or UPI payments.

## 4.3 Shop Owner

The shop owner manages the business.

Capabilities:
- Register a shop.
- Configure pricing.
- Manage printers.
- Manage staff accounts.
- Generate QR codes.
- View order history.
- View payment records.
- Manage shop settings.
- View printer utilization.
- View revenue reports.
- Export records.

## 4.4 Platform Administrator

Responsible for the SaaS platform.

Capabilities:
- Manage registered shops.
- Manage user accounts.
- Monitor system health.
- Manage subscriptions in future releases.
- Handle support and platform-level issues.

---

# 5. SYSTEM COMPONENTS

SmartPrint consists of four main components.

## Component A: Customer Web Application

A mobile-first website accessed through the shop QR code.

Responsibilities:
- Shop identification.
- Document upload.
- Document preview.
- Printing configuration.
- Price calculation.
- Order submission.
- Ticket generation.
- Order tracking.

## Component B: Shopkeeper Dashboard

A desktop-oriented web application.

Responsibilities:
- Print queue management.
- Order management.
- Printer availability dashboard.
- Manual printer selection.
- Print workflow initiation.
- Payment collection records.
- Analytics.

## Component C: Local Desktop Printer Application

A lightweight application installed on the shopkeeper's computer.

Responsibilities:
- Discover installed printers.
- Monitor printer status.
- Read printer capabilities.
- Report printer availability.
- Monitor spooler information where supported.
- Communicate with the cloud backend.
- Support the local printing workflow.

It must use existing operating system printer drivers rather than implementing custom printer drivers.

## Component D: Cloud Backend

Responsibilities:
- Authentication.
- Shop management.
- Customer orders.
- Document metadata.
- Secure file storage.
- Pricing calculations.
- Queue coordination.
- Printer telemetry.
- Payment records.
- Real-time updates.
- Analytics.

---

# 6. CUSTOMER APPLICATION

## 6.1 QR-Based Shop Access

Every registered shop receives:
- A unique shop ID.
- A unique storefront URL.
- A downloadable QR code.

Example:

`smartprint.app/shop/shop123`

Scanning the QR code opens the correct shop storefront.

The customer should immediately see:
- Shop name.
- Location.
- Available printing services.
- Printing prices.
- Operating hours.
- Upload document option.

## 6.2 Document Upload

Initial supported formats:
- PDF.
- JPG.
- JPEG.
- PNG.

The system should support multiple documents per order.

Validation:
- Maximum file size.
- Allowed file types.
- Page count.
- File readability.
- Document rendering.
- Corrupt file detection.

The upload interface should show progress and provide clear error messages.

## 6.3 Document Preview

Customers should be able to:
- Preview uploaded documents.
- View total pages.
- View page thumbnails.
- Select page ranges.
- Choose copies.
- Remove unwanted documents.

Every uploaded document should have independent printing settings.

## 6.4 Printing Configuration

Supported settings should include:

**Basic**
- Black-and-white.
- Colour.
- Single-sided.
- Double-sided.
- A4.
- A3.
- Portrait.
- Landscape.
- Number of copies.
- Page range.

**Optional**
- Collation.
- Multiple pages per sheet.
- Additional paper sizes.
- Paper types where supported.

Only options supported by the shop should be presented.

## 6.5 Price Calculation

The backend calculates the estimated amount using shop-specific pricing.

Example pricing configuration:

| Printing service | Example price |
|---|---:|
| A4 B&W single-sided | ₹2 |
| A4 B&W double-sided | ₹3 |
| A4 colour single-sided | ₹10 |
| A4 colour double-sided | ₹18 |

These are illustrative prices, not fixed platform-wide rates.

The pricing engine must account for:
- Selected pages.
- Number of copies.
- Colour mode.
- Duplex mode.
- Paper size.
- Shop-specific pricing.

The system should support both per-page-side and per-physical-sheet pricing policies.

The final price must be displayed before order submission.

The shopkeeper should not silently modify the submitted price. Any necessary correction must be recorded and shown to the customer.

## 6.6 Order Submission

The customer submits the order without making any online payment.

After submission:
- Generate a unique order ID.
- Generate a customer ticket number.
- Save the document securely.
- Add the order to the shop's queue.
- Display the estimated total.
- Display the tracking link.

Example confirmation:

**Your printing order has been submitted!**

Order ID: SP-00125  
Ticket: 125  
Estimated amount: ₹48  
Payment: Pay at shop counter  
Status: Waiting in queue

No payment gateway is involved.

## 6.7 Order Tracking

Customers should be able to track their orders through a secure order link.

Supported statuses:
- Submitted.
- Waiting in queue.
- Printing.
- Ready for collection.
- Collected.
- On hold.
- Failed.
- Cancelled.

The customer should not see internal printer details or other customers' information.

## 6.8 Customer Collection

Every order should have a unique ticket number and optionally a collection QR code.

The shopkeeper can scan the QR code or enter the ticket number when handing over documents.

This helps identify the correct customer and prevents document mix-ups.

---

# 7. SHOPKEEPER DASHBOARD

The shopkeeper dashboard is the primary operational interface.

It should be desktop-first, fast and easy to operate.

## 7.1 Dashboard Overview

Display the following statistics:

- Orders received today.
- Pending orders.
- Orders currently printing.
- Orders ready for collection.
- Completed orders.
- Unpaid orders.
- Total collected today.
- Online printers.
- Idle printers.
- Printing printers.
- Offline printers.

## 7.2 Print Queue

The print queue is the core feature of the shopkeeper dashboard.

All valid submitted orders automatically enter the queue.

Each order card should display:

- Ticket number.
- Order ID.
- Customer reference.
- Document name.
- Page count.
- Copies.
- Selected page range.
- Colour mode.
- Duplex mode.
- Paper size.
- Estimated amount.
- Submission time.
- Order status.

### Queue Behaviour

1. New orders enter the queue automatically.
2. Orders are arranged using FIFO by default.
3. The next eligible order is highlighted.
4. The shopkeeper opens an order.
5. The shopkeeper previews the document.
6. The shopkeeper reviews printing preferences.
7. The shopkeeper clicks Print.
8. The system displays compatible printers.
9. The shopkeeper selects a printer.
10. The native printing dialog opens.
11. The shopkeeper confirms printing.
12. The system records the print attempt.
13. The operator confirms successful output.
14. The order moves to Ready for Collection.
15. The next eligible order becomes highlighted.

### Queue Controls

- Print.
- Preview.
- Skip.
- Hold.
- Resume.
- Cancel.
- Reprint.
- Change printer.
- Mark ready for collection.
- Confirm collection.

The shopkeeper may process a different order when operationally necessary, but manual queue changes must be recorded.

---

# 8. PRINTER MANAGEMENT SYSTEM

Printer monitoring and workload utilization are major product differentiators.

## 8.1 Printer Discovery

The local application should automatically discover printers installed on the shopkeeper's computer.

Initial supported connection types:
- USB.
- Wi-Fi.
- Ethernet.
- Other printers installed through the operating system.

Windows is the first supported desktop platform.

The system should retrieve available information:
- Printer name.
- Model.
- Driver.
- Connection type.
- Supported capabilities.
- Current status.
- Active jobs.
- Pending jobs.

## 8.2 Printer Status

Every printer should have a monitored status.

| Status | Meaning |
|---|---|
| Online / Idle | Connected and no active jobs |
| Printing | Currently processing a print job |
| Busy | Has pending or active spooler jobs |
| Offline | Not responding or disconnected |
| Error | Reporting a printer or driver error |
| Unknown | Reliable status unavailable |

The dashboard must distinguish between a printer being online and a printer being available for a new order.

## 8.3 Printer Dashboard

Each printer should have an individual card displaying:
- Name.
- Model.
- Connection state.
- Current activity.
- Active jobs.
- Pending jobs.
- Colour capability.
- B&W capability.
- Paper-size capabilities.
- Duplex capability.
- Last status update.
- Error details.

The dashboard should refresh printer telemetry approximately every 5–10 seconds.

## 8.4 Printer Compatibility Profiles

Each printer should have a capability profile.

Example:

**HP LaserJet**
- B&W: Yes.
- Colour: No.
- A4: Yes.
- A3: No.
- Duplex: Yes.

**Canon PIXMA**
- B&W: Yes.
- Colour: Yes.
- A4: Yes.
- A3: No.
- Duplex: Driver-dependent.

Capabilities should be detected where possible and verified by the shopkeeper.

## 8.5 Idle Printer Identification

The system must actively highlight unused printers.

Example:

- Printer A: Printing 3 jobs.
- Printer B: Online and idle.
- Printer C: Offline.
- Printer D: Online and idle.

When a new order arrives, the dashboard should make compatible idle printers prominent.

This helps the operator avoid sending every order to the same printer.

## 8.6 Printer Utilization Analytics

Track:
- Total online time.
- Idle time.
- Active printing time.
- Completed jobs.
- Average jobs per hour.
- Estimated utilization percentage.

Formula:

Utilization = Printing Time / Online Time × 100

Display printer-level and shop-level utilization.

---

# 9. MANUAL PRINTING WORKFLOW

The product must never automatically print an order without shopkeeper authorization.

## 9.1 Print Action

When the shopkeeper clicks Print:

1. The system retrieves the selected order.
2. The system identifies the document and print settings.
3. Compatible printers are displayed.
4. The system highlights available and idle printers.
5. The shopkeeper selects the printer.
6. The local application opens the document through the native printing workflow.
7. The operating system uses the existing printer driver.
8. The shopkeeper confirms the print job.
9. The print submission is recorded.

## 9.2 Native Printer Selection

The initial implementation should use the existing operating system print dialog.

The platform should not develop custom drivers.

The local application is responsible for printer discovery and monitoring, while the operating system handles actual printer communication.

## 9.3 Print Job Tracking

A print job should have independent status:

- Not started.
- Printer selected.
- Awaiting confirmation.
- Submitted to operating system.
- Spooling.
- Printing.
- Completed.
- Failed.
- Cancelled.
- Unknown.

An operating system submission is not proof that the physical output was successfully produced.

The shopkeeper must confirm the printed output before the order becomes Ready for Collection.

## 9.4 Failure Handling

If a printer becomes unavailable:
- Show an error.
- Preserve the order.
- Allow printer reselection.
- Prevent automatic duplicate submissions.
- Record the failed attempt.
- Allow an authorized retry.

A retry must require explicit operator confirmation.

---

# 10. INTELLIGENT PRINTER RECOMMENDATIONS

The platform should suggest the most appropriate printer for each order.

Recommendations must remain advisory.

## 10.1 Recommendation Factors

- Printer compatibility.
- Online/offline status.
- Idle/busy status.
- Pending job count.
- Estimated workload.
- Printing speed.
- Colour requirements.
- Duplex requirements.
- Paper-size compatibility.

## 10.2 Example

A shop has:

| Printer | Capability | Status |
|---|---|---|
| HP LaserJet | B&W, 30 ppm | Printing |
| Canon PIXMA | Colour, 10 ppm | Idle |
| Epson EcoTank | Colour, 20 ppm | Idle |

An order requires 50 colour pages.

The system recommends Epson EcoTank because it is compatible, idle and has a higher stated printing speed.

The shopkeeper can still choose Canon.

The system should explain why a printer was recommended.

## 10.3 Workload Balancing

The system should prioritize compatible idle printers when presenting suggestions.

It should not automatically redistribute orders or send print jobs without approval.

The goal is to improve utilization while keeping the operator in control.

---

# 11. LOCAL DESKTOP APPLICATION

## 11.1 Purpose

A lightweight application installed on the shopkeeper's computer provides communication between the cloud platform and local printers.

## 11.2 Core Features

- Automatic printer discovery.
- Printer status monitoring.
- Printer capability detection.
- Spooler monitoring where supported.
- Active job monitoring.
- Secure backend connection.
- Heartbeat reporting.
- Connection recovery.
- Local print workflow support.

## 11.3 Recommended Technology

- Electron.
- Node.js.
- TypeScript.
- Windows Print Spooler APIs.
- Windows printing infrastructure.
- WebSocket / HTTPS communication.

The application should run in the background and start automatically when the shop computer starts.

Normal operation should not require administrator privileges wherever possible.

## 11.4 Device Authentication

Each installation must have:
- Installation ID.
- Shop ID.
- Device credentials.
- Last heartbeat.
- Connection state.

Only authorized desktop installations may report printer telemetry or access shop printing workflows.

---

# 12. PAYMENT MANAGEMENT — PAY AT COUNTER

This is an important product requirement.

**SmartPrint must not integrate an online payment gateway in the MVP.**

Customers should pay directly to the shopkeeper after receiving their printed documents.

This avoids payment gateway fees and keeps the system affordable for small printing businesses.

## 12.1 Customer Payment Workflow

1. Customer uploads documents.
2. System calculates estimated pricing.
3. Customer submits the order.
4. Order enters the print queue.
5. Shopkeeper prints the documents.
6. Customer receives the printout.
7. Customer pays at the counter.
8. Shopkeeper records the payment.
9. Order is marked collected and paid.

## 12.2 Accepted Payment Methods

The platform should support recording:

- Cash.
- UPI.
- Other.

UPI payments are made directly to the shopkeeper's own UPI ID or QR code.

The platform does not process or receive the payment.

## 12.3 Payment Status

Payment and order status must be independent.

Payment states:
- Unpaid.
- Partially paid.
- Paid.
- Refunded.
- Payment disputed, if recorded.

Payment method:
- Cash.
- UPI.
- Other.

## 12.4 Payment Collection Interface

When the customer collects their printout, the shopkeeper should see:

- Ticket number.
- Order amount.
- Amount already paid.
- Remaining balance.
- Payment method.

The operator selects the payment method and confirms the amount received.

The system records:
- Amount.
- Method.
- Operator.
- Timestamp.
- Associated order.

For UPI, the operator must verify receipt in the shop's bank or UPI application before marking it paid.

## 12.5 Partial Payments

The system should allow partial payment recording.

Example:
- Total: ₹100.
- Cash received: ₹50.
- Remaining: ₹50.
- Payment status: Partially paid.

## 12.6 Unpaid Orders

Orders that have been printed but not collected must remain unpaid.

The dashboard should prominently display outstanding collection amounts.

## 12.7 Daily Reconciliation

The owner should be able to view:

- Total completed orders.
- Total expected collections.
- Total cash collected.
- Total UPI collected.
- Total unpaid amounts.
- Partial payments.
- Refunds and adjustments.

The system should not claim that an amount was received merely because the operator selected a payment method. Payment recording is an operator-confirmed accounting event.

---

# 13. ORDER AND PAYMENT LIFECYCLE

Orders and payments must be managed independently.

## 13.1 Order Lifecycle

1. Submitted.
2. Waiting in queue.
3. Processing.
4. Printing.
5. Ready for collection.
6. Collected.
7. Completed.

Additional states:
- On hold.
- Failed.
- Cancelled.

## 13.2 Payment Lifecycle

1. Unpaid.
2. Partially paid.
3. Paid.
4. Refunded.

An order may be Ready for Collection while payment is still Unpaid.

An order should be considered fully completed when:
- Printing is confirmed.
- The documents are handed to the customer.
- The required payment is recorded.

This separation prevents the system from incorrectly marking printed but unpaid orders as financially settled.

---

# 14. COLLECTION MANAGEMENT

Every order should have a unique collection identifier.

The shopkeeper can:
- Scan the customer's collection QR code.
- Enter the ticket number.
- Search by order ID.

The dashboard retrieves the corresponding order.

Before handing over documents, display:
- Customer ticket.
- Document list.
- Printing completion.
- Total amount.
- Payment balance.
- Collection status.

After handover and payment recording, the order is closed.

If the customer collects the document but does not pay immediately, the operator must be able to record collection separately from payment and retain the outstanding balance.

---

# 15. SHOP REGISTRATION AND MANAGEMENT

The platform must support multiple shops from the beginning.

## Shop Registration

1. Owner creates an account.
2. Owner registers a shop.
3. Owner enters business information.
4. Owner configures prices.
5. Owner installs the desktop application.
6. Owner connects printers.
7. Owner generates the QR code.
8. Shop begins accepting orders.

## Shop Configuration

- Shop name.
- Unique ID.
- Address.
- Contact information.
- Operating hours.
- Available printing services.
- Pricing.
- Printer inventory.
- Staff accounts.
- QR code.

## Multi-Branch Readiness

The database architecture should support multiple branches per business in the future.

Each branch should maintain independent:
- Orders.
- Printers.
- Staff.
- Pricing.
- Payment records.
- Analytics.

---

# 16. NOTIFICATIONS

## Customer Notifications

- Order successfully submitted.
- Order waiting in queue.
- Printing started.
- Ready for collection.
- Order delayed or placed on hold.
- Order completed.

Initial implementation:
- Live order tracking.
- Optional email notifications.

WhatsApp integration can be added later.

## Shopkeeper Notifications

- New order received.
- Printer offline.
- Printer error.
- Printer monitoring agent disconnected.
- Print job failed.
- Order awaiting collection.
- Unpaid order outstanding.

---

# 17. ANALYTICS AND REPORTING

## 17.1 Order Analytics

- Orders today.
- Orders this week.
- Orders this month.
- Average processing time.
- Average order value.
- Peak ordering periods.
- Cancelled orders.
- Failed print jobs.

## 17.2 Printer Analytics

- Jobs per printer.
- Online time.
- Idle time.
- Printing time.
- Utilization.
- Average jobs per hour.
- Most-used printer.
- Least-used printer.

## 17.3 Financial Analytics

- Total expected revenue.
- Total collected revenue.
- Cash collections.
- UPI collections.
- Outstanding unpaid amounts.
- Partial payments.
- Refunds and adjustments.

## 17.4 Reporting

Support:
- Daily reports.
- Weekly reports.
- Monthly reports.
- CSV export.

PDF reporting can be introduced later.

---

# 18. TECHNICAL ARCHITECTURE

## 18.1 Recommended Technology Stack

| Component | Technology |
|---|---|
| Customer frontend | Next.js + React + TypeScript |
| Shopkeeper dashboard | Next.js + React + TypeScript |
| Backend | Node.js + NestJS |
| API | REST |
| Real-time updates | Socket.IO |
| Database | PostgreSQL |
| ORM | Prisma |
| File storage | S3-compatible private storage |
| Desktop application | Electron |
| Local printer monitoring | Windows Print Spooler APIs |
| Authentication | Secure session-based authentication |
| Background jobs | Redis + BullMQ, where required |
| Deployment | Vercel + cloud backend infrastructure |
| Monitoring | Sentry or equivalent |

## 18.2 Architecture

### Customer Layer
- QR access.
- Upload.
- Document preview.
- Print configuration.
- Price calculation.
- Order submission.
- Tracking.

### Cloud Layer
- User authentication.
- Shop management.
- Order management.
- File storage.
- Pricing.
- Queue coordination.
- Printer telemetry.
- Payment records.
- Notifications.

### Shopkeeper Layer
- Order queue.
- Printer dashboard.
- Printer selection.
- Print workflow.
- Collection.
- Payment recording.
- Analytics.

### Desktop Layer
- Printer discovery.
- Status monitoring.
- Driver capability information.
- Print workflow support.
- Spooler monitoring.
- Secure backend communication.

### Hardware Layer
- USB printers.
- Wi-Fi printers.
- Ethernet printers.
- Existing installed drivers.

## 18.3 Important Printing Architecture Decision

A browser alone cannot reliably discover all installed printers or determine whether a physical printer completed a job.

The desktop application is responsible for local printer monitoring.

The native operating system print dialog is responsible for printer selection and actual driver communication.

The shopkeeper authorizes every print job.

The cloud backend must never directly access printers over the public internet.

---

# 19. DATABASE DESIGN

Recommended entities:

## Users
- id
- name
- email
- phone
- password_hash / authentication_provider
- created_at

## Shops
- id
- owner_id
- name
- slug
- address
- contact
- operating_hours
- status
- created_at

## ShopStaff
- id
- shop_id
- user_id
- role
- permissions

## DesktopInstallations
- id
- shop_id
- installation_id
- device_name
- platform
- authentication_credentials_reference
- last_heartbeat
- connection_status

## Printers
- id
- shop_id
- installation_id
- printer_name
- printer_model
- driver_information
- capabilities
- connection_type
- current_status
- last_seen_at

## PrinterStatusHistory
- id
- printer_id
- status
- telemetry
- recorded_at

## Documents
- id
- order_id
- original_filename
- storage_key
- mime_type
- page_count
- file_size
- retention_expires_at

## Orders
- id
- shop_id
- ticket_number
- customer_reference
- subtotal
- total_amount
- order_status
- payment_status
- queue_position
- created_at
- updated_at

## PrintJobs
- id
- order_id
- document_id
- printer_id
- copies
- page_range
- colour_mode
- duplex_mode
- paper_size
- print_status
- submitted_at
- completed_at

## Payments
- id
- order_id
- amount
- payment_method
- payment_status
- recorded_by
- recorded_at
- notes

## Collections
- id
- order_id
- collection_status
- collection_reference
- collected_by
- collected_at

## ActivityLogs
- id
- shop_id
- user_id
- action
- entity_type
- entity_id
- metadata
- created_at

All shop-specific records must have strict tenant isolation.

Financial and printing activity must be auditable.

---

# 20. SECURITY AND PRIVACY

Customer documents may contain sensitive personal information.

Requirements:
- HTTPS for all network communication.
- Private object storage.
- Signed, short-lived file URLs.
- Role-based access control.
- Shop-level data isolation.
- Secure desktop-agent authentication.
- Rate-limited upload endpoints.
- File type and size validation.
- Malware scanning.
- Protection against malicious PDF files.
- Audit logging.
- Automatic document deletion.
- No public document URLs.

Recommended initial document retention policy:

Delete documents 24 hours after confirmed collection, with configurable exceptions for operational needs.

Uncollected orders should have a separate retention policy so that documents are not deleted while customers are still expected to collect their printouts.

The customer should be informed about document retention before submitting an order.

---

# 21. NON-FUNCTIONAL REQUIREMENTS

## Performance
- Fast dashboard loading.
- Real-time order updates.
- Efficient PDF previews.
- Resumable uploads.
- Low-latency printer telemetry updates.

## Reliability
- Persistent order queue.
- Retryable network operations.
- No accidental duplicate printing.
- Persistent print-job history.
- Recoverable desktop-agent disconnections.
- Accurate payment records.

## Scalability
- Multiple shops.
- Multiple printers per shop.
- Multiple operators.
- Concurrent customer uploads.
- Multi-branch support in future.

## Compatibility
- Windows-first desktop application.
- Existing printer drivers.
- Common USB and network printers.
- Modern desktop and mobile browsers.

---

# 22. MVP DEVELOPMENT ROADMAP

Development should happen in clearly defined phases.

## PHASE 1 — Core SaaS Platform

Build:
- User authentication.
- Shop registration.
- Shop configuration.
- QR generation.
- Customer storefront.
- Document upload.
- Document preview.
- Print settings.
- Pricing engine.
- Order creation.
- Unique ticket generation.
- Shopkeeper dashboard.
- Print queue.
- Order tracking.

**Deliverable:** A functioning QR-based order management platform without printer integration.

## PHASE 2 — Printer Monitoring

Build:
- Electron desktop application.
- Windows printer discovery.
- Printer inventory.
- Online/offline detection.
- Idle/busy/printing states.
- Capability profiles.
- Secure desktop authentication.
- Printer telemetry.
- Real-time dashboard synchronization.

**Deliverable:** A shopkeeper can see all installed printers and their reported availability.

## PHASE 3 — Manual Printing

Build:
- Document retrieval.
- Print button.
- Compatible printer selection.
- Native print dialog.
- Manual print authorization.
- Print-job recording.
- Failure handling.
- Reprint functionality.
- Collection status management.

**Deliverable:** Shopkeepers can process orders through their existing printers.

## PHASE 4 — Payment and Collection Management

Build:
- Cash payment recording.
- UPI payment recording.
- Partial payments.
- Outstanding balances.
- Collection QR codes.
- Collection confirmation.
- Daily reconciliation.
- Revenue dashboard.

**Deliverable:** The shopkeeper can manage printing, document collection and counter payments in one platform.

## PHASE 5 — Intelligent Printer Utilization

Build:
- Printer recommendations.
- Idle printer highlighting.
- Workload comparison.
- Estimated job duration.
- Printer utilization analytics.
- Underused printer identification.

**Deliverable:** The system helps shopkeepers distribute jobs more efficiently.

## PHASE 6 — Commercial SaaS

Build:
- Subscription management.
- Staff permissions.
- Multi-branch management.
- Advanced analytics.
- WhatsApp notifications.
- Advanced business reporting.
- Platform administration.

**Deliverable:** A commercially deployable multi-shop platform.

---

# 23. MVP ACCEPTANCE CRITERIA

## Customer
- [ ] Customer can scan a shop QR code.
- [ ] Correct shop is identified.
- [ ] Documents can be uploaded.
- [ ] Multiple documents are supported.
- [ ] Page count is detected.
- [ ] Documents can be previewed.
- [ ] Printing settings can be selected.
- [ ] Pricing is calculated.
- [ ] Order can be submitted without payment.
- [ ] Unique ticket is generated.
- [ ] Order status can be tracked.

## Shopkeeper
- [ ] Shopkeeper can log in.
- [ ] Orders appear automatically.
- [ ] Queue follows FIFO by default.
- [ ] Documents can be previewed.
- [ ] Orders can be skipped or held.
- [ ] Print jobs can be initiated manually.
- [ ] Collection can be confirmed.
- [ ] Cash and UPI payments can be recorded.

## Printer Management
- [ ] Desktop agent discovers installed printers.
- [ ] Multiple printers are displayed.
- [ ] Online/offline status is monitored.
- [ ] Idle and busy states are distinguished where supported.
- [ ] Printer capabilities are available.
- [ ] Printer status updates automatically.
- [ ] Idle compatible printers are highlighted.
- [ ] Agent reconnection works.

## Printing
- [ ] Shopkeeper can select Print.
- [ ] Compatible printers are displayed.
- [ ] Shopkeeper selects the printer.
- [ ] Native print dialog opens.
- [ ] Existing drivers are used.
- [ ] Print attempt is recorded.
- [ ] Failed jobs can be retried.
- [ ] Duplicate printing is guarded against.
- [ ] Physical output is confirmed by the operator.

## Payments and Collection
- [ ] No online payment gateway is required.
- [ ] Orders can be printed before payment.
- [ ] Payment is recorded at the counter.
- [ ] Cash is supported.
- [ ] UPI is supported as a manually verified payment method.
- [ ] Partial payments are supported.
- [ ] Unpaid orders remain visible.
- [ ] Collection and payment are independently tracked.
- [ ] Daily reconciliation is available.

## Security
- [ ] Shop data is isolated.
- [ ] Customer documents are private.
- [ ] Desktop agents authenticate securely.
- [ ] Document retention is enforced.
- [ ] Financial records are auditable.

---

# 24. FEATURES OUTSIDE THE MVP

Do not implement these initially:

- Automatic printing without shopkeeper confirmation.
- Custom printer drivers.
- Direct cloud-to-printer communication.
- Online payment gateways.
- Automatic bank or UPI payment verification.
- AI-based document editing.
- OCR-based document correction.
- Automatic toner and ink management.
- Physical inventory management.
- Native customer mobile applications.
- Multi-branch enterprise management.
- Automatic printer purchasing recommendations.

These features may be evaluated after real-world pilot testing.

---

# 25. FINAL PRODUCT DEFINITION

SmartPrint is a QR-based, multi-tenant printing shop management SaaS platform.

It enables customers to submit documents and configure printing requirements through a mobile website without waiting at the counter or making online payments.

Shopkeepers receive orders in a centralized print queue, monitor all connected printers, identify idle machines, select compatible printers manually and authorize each print job through existing operating system drivers.

After printing, customers collect their documents and pay directly at the counter using cash or UPI. The shopkeeper records the payment and closes the order.

The platform provides order management, printer utilization monitoring, payment records, collection management and business analytics through a unified dashboard.

**Core product promise:**

One QR code for customers.  
One queue for every order.  
One dashboard for every printer.  
One simple workflow for the entire printing shop.

**SmartPrint: Making every printing shop smarter, faster and easier to manage.**
