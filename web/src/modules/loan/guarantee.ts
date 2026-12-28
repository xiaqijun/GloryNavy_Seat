import type { Guarantee } from "./api";

export function canAnswerInvitation(invitation: Guarantee, user: string) {
  return !!user && invitation.state === "invited" &&
    invitation.guarantor_account_id === user &&
    !!invitation.borrower_account_id && invitation.borrower_account_id !== user &&
    (invitation.case_state === "submitted" || invitation.case_state === "awaiting_acceptance");
}
