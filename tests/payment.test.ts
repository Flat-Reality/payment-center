import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { royaltyPortfolio } from "../src/royalties";
import {
  validIban,
  validRouting,
  validateSupplier,
  payoutCodes,
  paymentMethodFor,
  safeUrl,
} from "../src/policy";

test("portfolio weights projects equally and includes missing shares as zero", () => {
  const groups = [
    { id: "a1", project: "Project A" },
    { id: "a2", project: " project a " },
    { id: "b1", project: "Project B" },
    { id: "other", project: "" },
  ];
  assert.deepEqual(
    royaltyPortfolio(groups, [
      { group_id: "a1", share: 40 },
      { group_id: "other", share: 90 },
    ]),
    { share: 10, projectCount: 2 },
  );
  assert.deepEqual(royaltyPortfolio(groups, []), { share: 0, projectCount: 2 });
  assert.deepEqual(royaltyPortfolio([], []), { share: null, projectCount: 0 });
});

test("bank validation, payout restrictions and explicit confirmation", () => {
  assert.equal(validIban("GB82 WEST 1234 5698 7654 32"), true);
  assert.equal(validIban("GB82 WEST 1234 5698 7654 33"), false);
  assert.equal(validRouting("021000021"), true);
  assert.equal(validRouting("000000000"), false);
  assert.equal(payoutCodes.includes("RU"), false);
  assert.equal(payoutCodes.includes("BY"), false);
  assert.equal(paymentMethodFor("US"), "swift");
  assert.equal(paymentMethodFor("GB"), "iban");
  assert.equal(paymentMethodFor("CA"), "swift");
  const data = {
    legalName: "Test Person",
    country: "GB",
    method: "iban",
    accountHolder: "Test Person",
    iban: "GB82WEST12345698765432",
    supplierType: "individual",
    nationalIdType: "passport",
    nationalIdNumber: "TEST123",
    taxId: "TEST456",
    contactPhone: "+44 7700 900123",
    residentialAddress: "1 Test Street",
    privacyAccepted: true,
    citizenship: "RU",
    confirmed: true,
  };
  assert.equal(validateSupplier(data), "");
  const us = {
    ...data,
    country: "US",
    method: "swift",
    accountNumber: "12345678",
    bankName: "Example Bank",
    swift: "TESTUS33",
  };
  assert.equal(validateSupplier(us), "");
  assert.match(
    validateSupplier({ ...us, method: "us_wire" }),
    /payment method/,
  );
  assert.match(
    validateSupplier({ ...data, supplierType: "company" }),
    /Individual/,
  );
  assert.match(
    validateSupplier({ ...data, nationalIdType: "constructor" }),
    /ID type/,
  );
  assert.match(
    validateSupplier({ ...data, nationalIdNumber: "" }),
    /ID number/,
  );
  assert.match(validateSupplier({ ...data, taxId: "" }), /TIN/);
  assert.match(validateSupplier({ ...data, contactPhone: "" }), /phone/);
  assert.match(
    validateSupplier({ ...data, residentialAddress: "" }),
    /address/,
  );
  assert.match(
    validateSupplier({ ...data, privacyAccepted: false }),
    /Privacy Policy/,
  );
  assert.match(validateSupplier({ ...data, confirmed: false }), /Confirm/);
  assert.match(validateSupplier({ ...data, country: "RU" }), /not supported/);
  assert.equal(
    validateSupplier({ ...data, country: "RU", method: "upwork" }, true),
    "",
  );
  assert.equal(safeUrl("javascript:alert(1)"), false);
  assert.equal(safeUrl("https://example.com/agreement"), true);
});

test("database enforces invite-only codes, one-use codes, approval history, access revocation, shares and private grants", async () => {
  const db = new PGlite();
  await db.exec(
    `create role anon;create role authenticated;create role service_role;create table public.workspace_email_queue(dedupe_key text unique,member_id text,recipient text,content jsonb);`,
  );

  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/20261130191318_payment_center.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/20261130202038_payment_center_live.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const scalar = async (sql: string, params: unknown[] = []) =>
    Object.values(
      (await db.query<Record<string, unknown>>(sql, params)).rows[0],
    )[0];
  const admin = String(
    await scalar(
      "insert into payment_members(email,name) values('admin@example.com','Admin') returning id",
    ),
  );
  const member = String(
    await scalar(
      "insert into payment_members(email,name) values('member@example.com','Member') returning id",
    ),
  );
  const cmd = async (action: string, data: unknown, isAdmin = true) =>
    db.query("select payment_command($1,$2,$3,$4::jsonb,$5)", [
      admin,
      isAdmin,
      action,
      JSON.stringify(data),
      "admin@example.com",
    ]);
  assert.equal(
    await scalar("select payment_request_code('unknown@example.com','x')"),
    false,
  );
  assert.equal(
    await scalar("select payment_request_code('member@example.com','right')"),
    true,
  );
  for (let i = 0; i < 5; i++)
    assert.equal(
      await scalar(
        "select payment_verify_code('member@example.com','wrong','token')",
      ),
      false,
    );
  assert.equal(
    await scalar(
      "select payment_verify_code('member@example.com','right','token')",
    ),
    false,
  );
  await db.exec(
    "update payment_codes set requested_at=now()-interval '2 minutes'",
  );
  assert.equal(
    await scalar("select payment_request_code('member@example.com','right')"),
    true,
  );
  assert.equal(
    await scalar(
      "select payment_verify_code('member@example.com','right','token')",
    ),
    true,
  );
  assert.equal(
    await scalar(
      "select payment_verify_code('member@example.com','right','another-token')",
    ),
    false,
  );
  await assert.rejects(
    cmd("company_share", { id: member, share: 2 }, false),
    /administrator/,
  );
  await cmd("company_share", { id: member, share: 80 });
  await assert.rejects(
    cmd("company_share", { id: admin, share: 30 }),
    /exceed/,
  );
  await cmd("save_group", {
    group: {
      id: "",
      name: "Test",
      project: "",
      description: "",
      basis: "Pool share",
      fields: [],
      reports: [],
    },
  });
  const group = String(await scalar("select id from payment_groups"));
  await cmd("save_allocation", {
    memberId: member,
    groupId: group,
    share: 75,
    contractUrl: "https://example.com/private",
    values: {},
  });
  await assert.rejects(
    cmd("save_allocation", {
      memberId: admin,
      groupId: group,
      share: 30,
      values: {},
    }),
    /exceed/,
  );
  await cmd("save_group", {
    group: {
      id: "",
      name: "Second group",
      project: "",
      description: "",
      basis: "Pool share",
      fields: [],
      reports: [],
    },
  });
  const secondGroup = String(
    await scalar("select id from payment_groups where name = 'Second group'"),
  );
  await cmd("save_allocation", {
    memberId: member,
    groupId: secondGroup,
    share: 25,
    values: {},
  });
  assert.equal(
    Number(
      await scalar(
        "select count(*) from payment_allocations where member_id = $1",
        [member],
      ),
    ),
    2,
  );
  assert.equal(
    Number(
      await scalar(
        "select share from payment_allocations where member_id = $1 and group_id = $2",
        [member, group],
      ),
    ),
    75,
  );
  await cmd("submit_supplier", { data: { legalName: "First" } });
  await assert.rejects(
    cmd("submit_supplier", { data: { legalName: "Second" } }),
    /duplicate/,
  );
  const rev = String(await scalar("select id from payment_revisions"));
  await assert.rejects(
    cmd("review_supplier", { id: rev, decision: "rejected", reason: "" }),
    /reason/,
  );
  await cmd("review_supplier", { id: rev, decision: "approved", reason: "" });
  assert.deepEqual(
    await scalar("select approved_supplier from payment_members where id=$1", [
      admin,
    ]),
    { legalName: "First" },
  );
  await assert.rejects(
    cmd("review_supplier", {
      id: rev,
      decision: "rejected",
      reason: "Too late",
    }),
    /already/,
  );
  await cmd("submit_supplier", { data: { legalName: "Changed" } });
  const next = String(
    await scalar("select id from payment_revisions where status='pending'"),
  );
  await cmd("review_supplier", {
    id: next,
    decision: "rejected",
    reason: "Please correct",
  });
  assert.deepEqual(
    await scalar("select approved_supplier from payment_members where id=$1", [
      admin,
    ]),
    { legalName: "First" },
  );
  await cmd("set_active", { id: member, active: false });
  assert.equal(await scalar("select count(*)::int from payment_sessions"), 0);
  assert.equal(
    await scalar("select payment_request_code('member@example.com','right')"),
    false,
  );
  assert.equal(
    await scalar(
      "select has_table_privilege('authenticated','public.payment_members','select')",
    ),
    false,
  );
  assert.equal(
    await scalar(
      "select has_function_privilege('anon','public.payment_command(uuid,boolean,text,jsonb,text)','execute')",
    ),
    false,
  );
  assert.ok(
    Number(await scalar("select count(*) from payment_mail_queue")) >= 3,
  );
  await db.close();
});
