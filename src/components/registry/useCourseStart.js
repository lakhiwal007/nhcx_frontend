import { useState } from "react";
import { api, markHandled } from "../../api";
import { toast } from "../../lib/toast";
import { formatCaseRef } from "../../lib/format.js";
import { courseFor } from "./registryUtil";

export default function useCourseStart({ navigate, from }) {
  const [prompt, setPrompt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const join = async (childId, course, visit) => {
    setBusy(true);
    setError(null);
    try {
      await api.prepareCashless({
        child_id: Number(childId),
        policy_number: course.policy_number,
        payer_id: course.payer_id,
        admission_id: visit.admission_id ?? visit.admission_no,
        course_case_id: course.cashless_case_id,
      });
      setPrompt(null);
      toast.success(`Visit added to ${formatCaseRef(course.cashless_case_id)}. Record the session there.`);
      navigate(`/case/${childId}/?case=${course.cashless_case_id}`, { state: { cashless_case_id: course.cashless_case_id, claim_id: null, from } });
    } catch (err) {
      markHandled(err);
      const message = err?.message || "The visit could not be added to the course.";
      if (prompt) setError(message);
      else toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  const offer = (childId, visit, cases, visits, otherwise) => {
    const found = courseFor(visit, cases, visits);
    if (!found) return otherwise();
    if (found.match) return join(childId, found.course, visit);
    setError(null);
    setPrompt({ childId, visit, course: found.course, otherwise });
  };

  const close = () => {
    setPrompt(null);
    setError(null);
  };

  const startNew = () => {
    const next = prompt?.otherwise;
    close();
    next?.();
  };

  return { prompt, busy, error, offer, close, startNew, confirm: () => prompt && join(prompt.childId, prompt.course, prompt.visit) };
}
