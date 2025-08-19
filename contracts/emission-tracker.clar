;; EcoMine Emission Tracker Contract
;; Clarity v2
;; Tracks and verifies carbon emissions from mining operations using oracle integration
;; Allows registration of mining sites, submission of emission data, oracle verification,
;; calculation of carbon footprints, and historical storage

(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-SITE u101)
(define-constant ERR-DATA-ALREADY-VERIFIED u102)
(define-constant ERR-INVALID-DATA u103)
(define-constant ERR-PAUSED u104)
(define-constant ERR-ZERO-ADDRESS u105)
(define-constant ERR-INVALID-AMOUNT u106)
(define-constant ERR-ORACLE-NOT-SET u107)
(define-constant ERR-DATA-NOT-PENDING u108)
(define-constant ERR-HISTORICAL-DATA-NOT-FOUND u109)
(define-constant ERR-SITE-ALREADY-REGISTERED u110)

;; Contract metadata
(define-constant CONTRACT-NAME "EcoMine Emission Tracker")
(define-constant VERSION "1.0.0")

;; Admin and contract state
(define-data-var admin principal tx-sender)
(define-data-var paused bool false)
(define-data-var oracle principal 'SP000000000000000000002Q6VF78) ;; Default to none, set later

;; Mining site data: principal -> {name: (string-ascii 50), registered-at: uint, active: bool}
(define-map mining-sites principal {name: (string-ascii 50), registered-at: uint, active: bool})

;; Pending emission submissions: (site, submission-id) -> {co2: uint, energy: uint, timestamp: uint, submitter: principal}
(define-map pending-submissions {site: principal, submission-id: uint} {co2: uint, energy: uint, timestamp: uint, submitter: principal})

;; Verified emissions: (site, verification-id) -> {co2: uint, energy: uint, timestamp: uint, footprint: uint, verifier: principal}
(define-map verified-emissions {site: principal, verification-id: uint} {co2: uint, energy: uint, timestamp: uint, footprint: uint, verifier: principal})

;; Submission counters per site
(define-map submission-counters principal uint)

;; Verification counters per site
(define-map verification-counters principal uint)

;; Historical footprints per site: list of verified footprints
(define-map historical-footprints principal (list 1000 uint)) ;; Max 1000 historical entries per site

;; Private helper: is-admin
(define-private (is-admin)
  (is-eq tx-sender (var-get admin))
)

;; Private helper: ensure not paused
(define-private (ensure-not-paused)
  (asserts! (not (var-get paused)) (err ERR-PAUSED))
)

;; Private helper: is-oracle
(define-private (is-oracle)
  (is-eq tx-sender (var-get oracle))
)

;; Private helper: calculate-footprint
;; Simple formula: footprint = co2 + (energy / 100)  ;; Example, in tons or units
(define-private (calculate-footprint (co2 uint) (energy uint))
  (+ co2 (/ energy u100))
)

;; Transfer admin rights
(define-public (transfer-admin (new-admin principal))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (is-eq new-admin 'SP000000000000000000002Q6VF78)) (err ERR-ZERO-ADDRESS))
    (var-set admin new-admin)
    (print {event: "admin-transferred", new-admin: new-admin})
    (ok true)
  )
)

;; Set oracle principal
(define-public (set-oracle (new-oracle principal))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (is-eq new-oracle 'SP000000000000000000002Q6VF78)) (err ERR-ZERO-ADDRESS))
    (var-set oracle new-oracle)
    (print {event: "oracle-set", new-oracle: new-oracle})
    (ok true)
  )
)

;; Pause/unpause the contract
(define-public (set-paused (pause bool))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (var-set paused pause)
    (print {event: "paused-set", pause: pause})
    (ok pause)
  )
)

;; Register a mining site
(define-public (register-site (site principal) (name (string-ascii 50)))
  (begin
    (ensure-not-paused)
    (asserts! (is-none (map-get? mining-sites site)) (err ERR-SITE-ALREADY-REGISTERED))
    (asserts! (not (is-eq site 'SP000000000000000000002Q6VF78)) (err ERR-ZERO-ADDRESS))
    (map-set mining-sites site {name: name, registered-at: block-height, active: true})
    (print {event: "site-registered", site: site, name: name})
    (ok true)
  )
)

;; Deactivate a mining site (admin only)
(define-public (deactivate-site (site principal))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (match (map-get? mining-sites site)
      data (begin
             (map-set mining-sites site (merge data {active: false}))
             (print {event: "site-deactivated", site: site})
             (ok true)
           )
      (err ERR-INVALID-SITE)
    )
  )
)

;; Submit emission data (by site owner)
(define-public (submit-emission-data (co2 uint) (energy uint) (timestamp uint))
  (begin
    (ensure-not-paused)
    (match (map-get? mining-sites tx-sender)
      site-data (begin
                  (asserts! (get active site-data) (err ERR-INVALID-SITE))
                  (asserts! (> co2 u0) (err ERR-INVALID-AMOUNT))
                  (asserts! (> energy u0) (err ERR-INVALID-AMOUNT))
                  (let ((counter (default-to u0 (map-get? submission-counters tx-sender)))
                        (new-counter (+ counter u1)))
                    (map-set pending-submissions {site: tx-sender, submission-id: new-counter} {co2: co2, energy: energy, timestamp: timestamp, submitter: tx-sender})
                    (map-set submission-counters tx-sender new-counter)
                    (print {event: "emission-submitted", site: tx-sender, submission-id: new-counter, co2: co2, energy: energy})
                    (ok new-counter)
                  )
                )
      (err ERR-INVALID-SITE)
    )
  )
)

;; Verify pending submission (by oracle)
(define-public (verify-submission (site principal) (submission-id uint) (verified-co2 uint) (verified-energy uint))
  (begin
    (ensure-not-paused)
    (asserts! (is-oracle) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-some (map-get? oracle)) (err ERR-ORACLE-NOT-SET))
    (match (map-get? pending-submissions {site: site, submission-id: submission-id})
      pending-data (begin
                     (asserts! (> verified-co2 u0) (err ERR-INVALID-AMOUNT))
                     (asserts! (> verified-energy u0) (err ERR-INVALID-AMOUNT))
                     (let ((footprint (calculate-footprint verified-co2 verified-energy))
                           (v-counter (default-to u0 (map-get? verification-counters site)))
                           (new-v-counter (+ v-counter u1))
                           (timestamp (get timestamp pending-data)))
                       (map-set verified-emissions {site: site, verification-id: new-v-counter}
                         {co2: verified-co2, energy: verified-energy, timestamp: timestamp, footprint: footprint, verifier: tx-sender})
                       (map-set verification-counters site new-v-counter)
                       ;; Append to historical footprints
                       (let ((history (default-to (list) (map-get? historical-footprints site))))
                         (asserts! (< (len history) u1000) (err ERR-INVALID-DATA)) ;; Prevent overflow
                         (map-set historical-footprints site (unwrap-panic (as-max-len? (append history footprint) u1000)))
                       )
                       (map-delete pending-submissions {site: site, submission-id: submission-id})
                       (print {event: "emission-verified", site: site, verification-id: new-v-counter, footprint: footprint})
                       (ok new-v-counter)
                     )
                   )
      (err ERR-DATA-NOT-PENDING)
    )
  )
)

;; Reject pending submission (by oracle)
(define-public (reject-submission (site principal) (submission-id uint))
  (begin
    (ensure-not-paused)
    (asserts! (is-oracle) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-some (map-get? pending-submissions {site: site, submission-id: submission-id})) (err ERR-DATA-NOT-PENDING))
    (map-delete pending-submissions {site: site, submission-id: submission-id})
    (print {event: "submission-rejected", site: site, submission-id: submission-id})
    (ok true)
  )
)

;; Read-only: get site info
(define-read-only (get-site-info (site principal))
  (ok (map-get? mining-sites site))
)

;; Read-only: get pending submission
(define-read-only (get-pending-submission (site principal) (submission-id uint))
  (ok (map-get? pending-submissions {site: site, submission-id: submission-id}))
)

;; Read-only: get verified emission
(define-read-only (get-verified-emission (site principal) (verification-id uint))
  (ok (map-get? verified-emissions {site: site, verification-id: verification-id}))
)

;; Read-only: get latest footprint
(define-read-only (get-latest-footprint (site principal))
  (let ((history (default-to (list) (map-get? historical-footprints site))))
    (if (> (len history) u0)
        (ok (element-at history (- (len history) u1)))
        (err ERR-HISTORICAL-DATA-NOT-FOUND)
    )
  )
)

;; Read-only: get historical footprints
(define-read-only (get-historical-footprints (site principal))
  (ok (default-to (list) (map-get? historical-footprints site)))
)

;; Read-only: get submission count
(define-read-only (get-submission-count (site principal))
  (ok (default-to u0 (map-get? submission-counters site)))
)

;; Read-only: get verification count
(define-read-only (get-verification-count (site principal))
  (ok (default-to u0 (map-get? verification-counters site)))
)

;; Read-only: get admin
(define-read-only (get-admin)
  (ok (var-get admin))
)

;; Read-only: get oracle
(define-read-only (get-oracle)
  (ok (var-get oracle))
)

;; Read-only: check if paused
(define-read-only (is-paused)
  (ok (var-get paused))
)

;; Read-only: calculate footprint (for testing)
(define-read-only (compute-footprint (co2 uint) (energy uint))
  (ok (calculate-footprint co2 energy))
)