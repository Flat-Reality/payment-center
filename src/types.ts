export type SupplierData = {
  legalName: string;
  country: string;
  method: "iban" | "swift" | "us_wire" | "upwork";
  accountHolder: string;
  iban: string;
  bankName: string;
  swift: string;
  accountNumber: string;
  routingNumber: string;
  taxCountry: string;
  citizenship: string;
  taxId: string;
  confirmed: boolean;
  supplierType?: "individual";
  nationalIdType?: string;
  nationalIdNumber?: string;
  contactPhone?: string;
  residentialAddress?: string;
  privacyAccepted?: boolean;
};
export type Member = {
  id: string;
  email: string;
  name: string;
  active: boolean;
  workspace_id: string | null;
  entra_object_id: string | null;
  payment_method: "bank" | "upwork";
  approved_supplier: SupplierData | null;
};
export type Group = {
  icon_url?: string;
  id: string;
  name: string;
  project: string;
  description: string;
  basis: string;
  fields: string[];
  reports: { title: string; url: string }[];
};
export type Allocation = {
  id: string;
  member_id: string;
  group_id: string;
  share: number;
  contract_url: string;
  values: Record<string, string>;
};
export type Revision = {
  id: string;
  member_id: string;
  data: SupplierData;
  status: "pending" | "approved" | "rejected";
  reason: string;
  created_at: string;
};
export type WorkspacePerson = {
  id: string;
  name: string;
  email: string;
  status: string;
  entra_object_id: string | null;
  payment_method: "bank" | "upwork";
};
export type RoyaltyPortfolio = { share: number | null; projectCount: number };

export type Snapshot = {
  royaltyPortfolio?: RoyaltyPortfolio;
  member: Member;
  admin: boolean;
  members: Member[];
  groups: Group[];
  allocations: Allocation[];
  revisions: Revision[];
  workspace: WorkspacePerson[];
  prefill: Partial<SupplierData>;
};
