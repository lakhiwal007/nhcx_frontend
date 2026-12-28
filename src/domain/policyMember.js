const norm = (value) => String(value || "").replace(/\s+/g, "").toUpperCase();
const sameNumber = (a, b) => !!a?.policy_number && !!b?.policy_number && norm(a.policy_number) === norm(b.policy_number);

export const caseMemberOf = (record, policy) => (sameNumber(record, policy) && record.beneficiary_member_id) || null;

export const isChosenPolicy = (row, chosen, caseMember = null) => {
  if (!sameNumber(row, chosen)) return false;
  if (row.shared_number) return !!row.member_id && row.member_id === (caseMember || chosen.member_id);
  const member = chosen.member_id || caseMember;
  return !row.member_id || !member || row.member_id === member;
};

export const withChosenMember = (policy, chosen, caseMember = null) =>
  sameNumber(policy, chosen) && policy.member_id && policy.member_id !== (caseMember || chosen.member_id) ? { ...policy, shared_number: true } : policy;

export const policyChangeNames = (from, to, caseMember = null) => {
  const nameOf = (policy, name) => name || policy?.policy_number;
  const fromName = nameOf(from, from?.product_name);
  const toName = nameOf(to, to?.product_name || to?.plan_name);
  if (!sameNumber(from, to) || !to?.member_id) return { from: fromName, to: toName };
  const fromMember = caseMember || from?.member_id;
  return { from: fromMember ? `${fromName}, member ID ${fromMember}` : fromName, to: `${toName}, member ID ${to.member_id}` };
};
