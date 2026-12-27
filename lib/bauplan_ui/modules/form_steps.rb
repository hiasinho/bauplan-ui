# frozen_string_literal: true
# One long form shown a step at a time. The server always renders every step, field and final action, with
# Back and Next hidden together, so the form is complete without JavaScript. form_steps.js owns all hiding.
module BauplanUI
  FORM_STEP_BODY = {slot: %i[content layout group control action media], min: 1}.freeze

  class View
    # The heading is the focus target after a step change, so it also carries the position.
    def form_steps_heading(title, index, total)
      h2(class: "bpu-form-step-title", tabindex: -1, data_bpu_step_title: true) do
        span(class: "bpu-form-step-count", data_bpu_step_count: true) do
          plain ui_t("form_steps.step", step: index + 1, total: total)
        end
        plain " "
        span { plain title }
      end
    end
  end

  register :form_steps, kind: :group,
    required: {steps: {list: {record: {title: :text, children: FORM_STEP_BODY}}, min: 2}, actions: {slot: %i[action], min: 1}},
    optional: BASE.merge(current: :integer, back_label: :text, next_label: :text) do |n|
    total = n[:steps].length
    current = n.fetch(:current, 1)
    BauplanUI.fail_at("form_steps.current", "expected a step from 1 to #{total}") unless current.between?(1, total)
    BauplanUI.fail_at("form_steps", "form steps cannot be nested") if @in_form_steps

    # Steps divide the surrounding form, so a form inside one would be nested.
    outer_form = @in_native_form
    @in_form_steps = @in_native_form = true
    begin
      div(**attrs(n), class: "bpu-form-steps", data_bpu_steps: true, data_bpu_current: current.to_s) do
        n[:steps].each_with_index do |step, index|
          div(class: "bpu-form-step", role: "group", aria_label: step[:title], data_bpu_step: true) do
            div(class: "bpu-form-step-head") do
              form_steps_heading(step[:title], index, total)
              # The count above says the same in words.
              progress(class: "bpu-form-step-track", max: total, value: index + 1, aria_hidden: "true")
            end
            div(class: "bpu-stack", data_gap: "lg") { nodes(step[:children]) }
          end
        end
        div(class: "bpu-form-steps-foot") do
          div(class: "bpu-form-steps-controls", data_bpu_step_controls: true, hidden: true) do
            draw(ui: "button", label: n.fetch(:back_label) { ui_t("form_steps.back") }, icon: "chevron-left",
                 data: {"bpu-step-back" => "true"})
            draw(ui: "button", label: n.fetch(:next_label) { ui_t("form_steps.next") }, trailing: "chevron-right",
                 variant: "primary", data: {"bpu-step-next" => "true"})
          end
          div(class: "bpu-form-steps-actions", data_bpu_step_actions: true) { nodes(n[:actions]) }
        end
      end
    ensure
      @in_form_steps = false
      @in_native_form = outer_form
    end
  end
end
