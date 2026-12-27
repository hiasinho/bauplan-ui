# frozen_string_literal: true

# Copy into config/initializers/decision_dialog.rb and register once at boot.
# Try: bundle exec bauplan-ui -r examples/decision_dialog.rb example decision_dialog
#      bundle exec bauplan-ui -r examples/decision_dialog.rb preview
# Render with bauplan_ui inside .bpu, outside any other form. Load bauplan-ui.js
# for dialog behavior. Rails supplies the CSRF token. Use a local mutation route
# (POST by default) and resolved control names (not attribute:).
# Authorize the decision, permit its params and validate on the server. On a
# failed submission, return 422 with open: true and values/errors in fields.
BauplanUI.compose :decision_dialog, kind: :action,
  description: "A dialog that submits a decision through an independent native form.",
  required: {title: :text, trigger_label: :text, submit_label: :text, url: :href},
  optional: {description: :text, cancel_label: :text, method: %w[post patch put delete], open: :bool},
  required_slots: {fields: [:control]},
  example: {
    ui: :decision_dialog, title: "Request drawing changes", trigger_label: "Request changes",
    submit_label: "Send request", url: "/drawings/42/change_requests",
    description: "The drawing returns to its author with your note.",
    fields: [{ui: :textarea, name: "decision[note]", label: "Changes needed", rows: 3, required: true}]
  } do |p|
  actions = {ui: :cluster, justify: :end, gap: :sm, children: [
    {ui: :button, label: p.fetch(:cancel_label, "Cancel"), close: true},
    {ui: :button, label: p[:submit_label], type: :submit, variant: :primary}
  ]}
  {
    ui: :dialog, **p.slice(:title, :description, :open),
    trigger: {ui: :button, label: p[:trigger_label]},
    children: [{ui: :form, url: p[:url], method: p.fetch(:method, "post"), children: [*p[:fields], actions]}]
  }
end
