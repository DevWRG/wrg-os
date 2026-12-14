// Tes `subjectGrup` — nama grup dari record capture (tap openclaw group_subject)
// yang disimpan ke wa_group_subject dan wa_message.group_name.

import test from "node:test";
import assert from "node:assert/strict";

import { subjectGrup } from "./wa.js";

const G = "120363000000000001@g.us";

test("subject grup di-trim", () => {
  assert.equal(subjectGrup({ group_jid: G, group_subject: "  Tim Servis Contoh " }), "Tim Servis Contoh");
});

test("DM tak punya subject grup", () => {
  assert.equal(subjectGrup({ group_jid: null, sender: "628000@s.whatsapp.net", group_subject: "x" }), null);
});

test("kosong, hilang, atau berupa JID → null", () => {
  assert.equal(subjectGrup({ group_jid: G, group_subject: "   " }), null);
  assert.equal(subjectGrup({ group_jid: G }), null);
  assert.equal(subjectGrup({ group_jid: G, group_subject: G }), null);
});
