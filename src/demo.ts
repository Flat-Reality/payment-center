import { royaltyPortfolio } from "./royalties";
import type { Snapshot } from "./types";
export const demo: Snapshot = {
  member: {
    id: "demo-andy",
    email: "andy.scarlett@flatreality.eu",
    name: "Andy Scarlett",
    active: true,
    workspace_id: "FR-DEMO",
    entra_object_id: "demo",
    payment_method: "bank",
    approved_supplier: null,
  },
  admin: true,
  members: [],
  prefill: { legalName: "Andy Scarlett", country: "ES", taxCountry: "ES" },
  workspace: [
    {
      id: "workspace-demo",
      name: "Alex Morgan",
      email: "alex@example.com",
      status: "suspended",
      entra_object_id: "demo-external",
      payment_method: "upwork",
    },
  ],
  groups: [
    {
      id: "nick",
      name: "The Nick Beneficial Group",
      project: "The Nick",
      description: "Your participation in the world of The Nick.",
      basis:
        "Share of the distributable royalty pool for The Nick, as defined in your agreement.",
      fields: ["Effective date"],
      reports: [],
    },
    {
      id: "rain",
      name: "RAIN HEART Beneficial Group",
      project: "RAIN HEART",
      description: "A shared vision. A lasting contribution.",
      basis: "Share of the distributable royalty pool for RAIN HEART.",
      fields: [],
      reports: [],
    },
  ],
  allocations: [
    {
      id: "a1",
      member_id: "demo-andy",
      group_id: "nick",
      share: 12.5,
      contract_url: "",
      values: { "Effective date": "01 November 2026" },
    },
    {
      id: "a2",
      member_id: "demo-andy",
      group_id: "rain",
      share: 5,
      contract_url: "",
      values: {},
    },
  ],
  revisions: [],
};
demo.royaltyPortfolio = royaltyPortfolio(demo.groups, demo.allocations);
demo.members = [
  demo.member,
  {
    ...demo.member,
    id: "demo-external",
    name: "Jordan Lee",
    email: "jordan@example.com",
    workspace_id: null,
    entra_object_id: null,
  },
];
