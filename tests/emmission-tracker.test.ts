import { describe, it, expect, beforeEach } from "vitest";

interface MiningSite {
  name: string;
  registeredAt: bigint;
  active: boolean;
}

interface EmissionData {
  co2: bigint;
  energy: bigint;
  timestamp: bigint;
  submitter?: string;
  footprint?: bigint;
  verifier?: string;
}

interface MockContract {
  admin: string;
  paused: boolean;
  oracle: string;
  miningSites: Map<string, MiningSite>;
  pendingSubmissions: Map<string, EmissionData>;
  verifiedEmissions: Map<string, EmissionData>;
  submissionCounters: Map<string, bigint>;
  verificationCounters: Map<string, bigint>;
  historicalFootprints: Map<string, bigint[]>;
  blockHeight: bigint;
  isAdmin(caller: string): boolean;
  isOracle(caller: string): boolean;
  setPaused(caller: string, pause: boolean): { value: boolean } | { error: number };
  setOracle(caller: string, newOracle: string): { value: boolean } | { error: number };
  registerSite(caller: string, site: string, name: string): { value: boolean } | { error: number };
  deactivateSite(caller: string, site: string): { value: boolean } | { error: number };
  submitEmissionData(caller: string, co2: bigint, energy: bigint, timestamp: bigint): { value: bigint } | { error: number };
  verifySubmission(caller: string, site: string, submissionId: bigint, verifiedCo2: bigint, verifiedEnergy: bigint): { value: bigint } | { error: number };
  rejectSubmission(caller: string, site: string, submissionId: bigint): { value: boolean } | { error: number };
  getSiteInfo(site: string): { value: MiningSite | undefined };
  getLatestFootprint(site: string): { value: bigint } | { error: number };
}

const mockContract: MockContract = {
  admin: "ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM",
  paused: false,
  oracle: "SP000000000000000000002Q6VF78",
  miningSites: new Map(),
  pendingSubmissions: new Map(),
  verifiedEmissions: new Map(),
  submissionCounters: new Map(),
  verificationCounters: new Map(),
  historicalFootprints: new Map(),
  blockHeight: 100n,
  isAdmin(caller: string) {
    return caller === this.admin;
  },
  isOracle(caller: string) {
    return caller === this.oracle;
  },
  setPaused(caller: string, pause: boolean) {
    if (!this.isAdmin(caller)) return { error: 100 };
    this.paused = pause;
    return { value: pause };
  },
  setOracle(caller: string, newOracle: string) {
    if (!this.isAdmin(caller)) return { error: 100 };
    if (newOracle === "SP000000000000000000002Q6VF78") return { error: 105 };
    this.oracle = newOracle;
    return { value: true };
  },
  registerSite(caller: string, site: string, name: string) {
    if (this.paused) return { error: 104 };
    if (this.miningSites.has(site)) return { error: 110 };
    if (site === "SP000000000000000000002Q6VF78") return { error: 105 };
    this.miningSites.set(site, { name, registeredAt: this.blockHeight, active: true });
    return { value: true };
  },
  deactivateSite(caller: string, site: string) {
    if (!this.isAdmin(caller)) return { error: 100 };
    const siteData = this.miningSites.get(site);
    if (!siteData) return { error: 101 };
    this.miningSites.set(site, { ...siteData, active: false });
    return { value: true };
  },
  submitEmissionData(caller: string, co2: bigint, energy: bigint, timestamp: bigint) {
    if (this.paused) return { error: 104 };
    const siteData = this.miningSites.get(caller);
    if (!siteData || !siteData.active) return { error: 101 };
    if (co2 <= 0n || energy <= 0n) return { error: 106 };
    const counter = (this.submissionCounters.get(caller) || 0n) + 1n;
    const key = `${caller}-${counter}`;
    this.pendingSubmissions.set(key, { co2, energy, timestamp, submitter: caller });
    this.submissionCounters.set(caller, counter);
    return { value: counter };
  },
  verifySubmission(caller: string, site: string, submissionId: bigint, verifiedCo2: bigint, verifiedEnergy: bigint) {
    if (this.paused) return { error: 104 };
    if (!this.isOracle(caller)) return { error: 100 };
    if (this.oracle === "SP000000000000000000002Q6VF78") return { error: 107 };
    if (verifiedCo2 <= 0n || verifiedEnergy <= 0n) return { error: 106 };
    const pKey = `${site}-${submissionId}`;
    const pending = this.pendingSubmissions.get(pKey);
    if (!pending) return { error: 108 };
    const footprint = verifiedCo2 + verifiedEnergy / 100n;
    const vCounter = (this.verificationCounters.get(site) || 0n) + 1n;
    const vKey = `${site}-${vCounter}`;
    this.verifiedEmissions.set(vKey, { co2: verifiedCo2, energy: verifiedEnergy, timestamp: pending.timestamp, footprint, verifier: caller });
    this.verificationCounters.set(site, vCounter);
    let history = this.historicalFootprints.get(site) || [];
    if (history.length >= 1000) return { error: 103 };
    history.push(footprint);
    this.historicalFootprints.set(site, history);
    this.pendingSubmissions.delete(pKey);
    return { value: vCounter };
  },
  rejectSubmission(caller: string, site: string, submissionId: bigint) {
    if (this.paused) return { error: 104 };
    if (!this.isOracle(caller)) return { error: 100 };
    const pKey = `${site}-${submissionId}`;
    if (!this.pendingSubmissions.has(pKey)) return { error: 108 };
    this.pendingSubmissions.delete(pKey);
    return { value: true };
  },
  getSiteInfo(site: string) {
    return { value: this.miningSites.get(site) };
  },
  getLatestFootprint(site: string) {
    const history = this.historicalFootprints.get(site) || [];
    if (history.length === 0) return { error: 109 };
    return { value: history[history.length - 1] };
  },
};

describe("EcoMine Emission Tracker", () => {
  beforeEach(() => {
    mockContract.admin = "ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM";
    mockContract.paused = false;
    mockContract.oracle = "SP000000000000000000002Q6VF78";
    mockContract.miningSites = new Map();
    mockContract.pendingSubmissions = new Map();
    mockContract.verifiedEmissions = new Map();
    mockContract.submissionCounters = new Map();
    mockContract.verificationCounters = new Map();
    mockContract.historicalFootprints = new Map();
    mockContract.blockHeight = 100n;
  });

  it("should set oracle when called by admin", () => {
    const result = mockContract.setOracle(mockContract.admin, "ST2CY5V39NHDP5PWEYNE3GKOWNZ5DNSMMQMFEG202");
    expect(result).toEqual({ value: true });
    expect(mockContract.oracle).toBe("ST2CY5V39NHDP5PWEYNE3GKOWNZ5DNSMMQMFEG202");
  });

  it("should prevent non-admin from setting oracle", () => {
    const result = mockContract.setOracle("ST3NBRSFKX28FQ2ZJ1MAKX58HKHSDGNV5N7R21XCP", "ST2CY5...");
    expect(result).toEqual({ error: 100 });
  });

  it("should register a mining site", () => {
    const result = mockContract.registerSite("ST2CY5V39NHDP5PWEYNE3GKOWNZ5DNSMMQMFEG202", "ST2CY5V39NHDP5PWEYNE3GKOWNZ5DNSMMQMFEG202", "Mine A");
    expect(result).toEqual({ value: true });
    const siteInfo = mockContract.getSiteInfo("ST2CY5V39NHDP5PWEYNE3GKOWNZ5DNSMMQMFEG202").value;
    expect(siteInfo?.name).toBe("Mine A");
    expect(siteInfo?.active).toBe(true);
  });

  it("should prevent registering duplicate site", () => {
    mockContract.registerSite("ST2CY5...", "ST2CY5...", "Mine A");
    const result = mockContract.registerSite("ST2CY5...", "ST2CY5...", "Mine B");
    expect(result).toEqual({ error: 110 });
  });

  it("should submit emission data for registered site", () => {
    mockContract.registerSite("ST2CY5...", "ST2CY5...", "Mine A");
    const result = mockContract.submitEmissionData("ST2CY5...", 1000n, 50000n, 1234567890n);
    expect(result).toEqual({ value: 1n });
    const key = "ST2CY5...-1";
    expect(mockContract.pendingSubmissions.get(key)?.co2).toBe(1000n);
  });

  it("should prevent submission from unregistered site", () => {
    const result = mockContract.submitEmissionData("ST3NB...", 1000n, 50000n, 1234567890n);
    expect(result).toEqual({ error: 101 });
  });

  it("should reject submission by oracle", () => {
    mockContract.setOracle(mockContract.admin, "ST3NB...");
    mockContract.registerSite("ST2CY5...", "ST2CY5...", "Mine A");
    mockContract.submitEmissionData("ST2CY5...", 1000n, 50000n, 1234567890n);
    const result = mockContract.rejectSubmission("ST3NB...", "ST2CY5...", 1n);
    expect(result).toEqual({ value: true });
    const key = "ST2CY5...-1";
    expect(mockContract.pendingSubmissions.has(key)).toBe(false);
  });

  it("should get latest footprint", () => {
    mockContract.setOracle(mockContract.admin, "ST3NB...");
    mockContract.registerSite("ST2CY5...", "ST2CY5...", "Mine A");
    mockContract.submitEmissionData("ST2CY5...", 1000n, 50000n, 1234567890n);
    mockContract.verifySubmission("ST3NB...", "ST2CY5...", 1n, 1000n, 50000n);
    const result = mockContract.getLatestFootprint("ST2CY5...");
    expect(result).toEqual({ value: 1000n + 500n });
  });

  it("should not allow actions when paused", () => {
    mockContract.setPaused(mockContract.admin, true);
    const regResult = mockContract.registerSite("ST2CY5...", "ST2CY5...", "Mine A");
    expect(regResult).toEqual({ error: 104 });
    const subResult = mockContract.submitEmissionData("ST2CY5...", 1000n, 50000n, 1234567890n);
    expect(subResult).toEqual({ error: 104 });
  });
});