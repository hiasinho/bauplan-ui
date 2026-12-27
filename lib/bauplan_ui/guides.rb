# frozen_string_literal: true

module BauplanUI
  # CLI-only task index. Keep prop definitions and runnable component examples
  # in the registry and catalog; curate only cross-component choices here.
  module Guides
    LOOKUP = {
      contract: "bundle exec bauplan-ui contract NODE --compact",
      example: "bundle exec bauplan-ui example NODE",
      project: "For trusted standalone registrations put -r FILE before the command."
    }.freeze

    WORKFLOWS = {
      "screens" => {
        jobs: {
          application_navigation: %w[app_shell sidebar],
          existing_main: %w[page page_header],
          record_list: %w[index link],
          grouped_preferences: %w[settings settings_layout],
          simultaneous_regions: %w[master_detail columns grid],
          related_controls: %w[stack cluster split]
        },
        rails: {
          helper: 'def rooms_screen(rooms); rows = rooms.map { |r| [{ui: :link, label: r.name, href: edit_room_path(r)}] }; {ui: :index, title: "Rooms", headers: ["Room"], rows: rows.presence, message: "No rooms yet"}.compact; end',
          view: '<%= bauplan_ui(rooms_screen(@rooms)) %>',
          layout: '<%= bauplan_ui ui: :app_shell, mode: :page, brand: {title: "Studio"}, label: "Workspace", groups: [{links: [{label: "Rooms", href: rooms_path}]}] do %><%= yield %><% end %>',
          body_slots: RAILS_BODIES,
          composition: "Return typed Ruby nodes from helpers. Only Rails Helper#bauplan_ui accepts a block in place of a body slot. Never put yield or HTML in a node.",
          reuse: "Register typed recipes once with BauplanUI.compose. Include description: and example: as in examples/decision_dialog.rb."
        },
        checks: [
          "app_shell includes a page; choose sidebar for direct children. Use mode: :page for one main landmark, :embedded inside another. Without navigation use page inside the existing main.",
          "Test loading, empty and error states. Narrow master_detail stacks master before detail; it never switches panes. For long lists use a route or sheet.",
          "Check focus and long labels on phone and desktop. Scope repeated links to the record in Capybara."
        ]
      },
      "forms" => {
        jobs: {
          edit_record: %w[stack input textarea native_select],
          dependent_fields: %w[conditional switch],
          validation: %w[error_summary],
          independent_submission: %w[form button]
        },
        rails: {
          binding: FORM_CONTRACT.slice(:inferred, :rules),
          helper: 'def room_editor; {ui: :stack, children: [{ui: :error_summary}, {ui: :input, attribute: :name}, {ui: :button, type: :submit, label: "Save room"}]}; end',
          model: '<%= bauplan_ui_form(room_editor, model: @room) %>',
          builder: '<%= form_with model: @room, builder: BauplanUI::FormBuilder do |f| %><%= f.bauplan_ui(room_editor) %><% end %>',
          native: '<%= bauplan_ui(ui: :form, url: rooms_path, method: :get, children: [{ui: :input, label: "Room", name: "q"}, {ui: :button, type: :submit, label: "Search"}]) %>',
          choice: "Use attribute: on bound controls. f.bauplan_ui renders a subtree in the current builder. For independent native forms use sibling form nodes and give controls a name: instead of a binding. Never nest forms."
        },
        checks: [
          "Authorize collections, give native_select options unique values and permit attributes explicitly. Enforce conditions on the server even without JavaScript.",
          "Use Capybara fill_in, check and choose by visible label, then click_button 'Save room'. Redisplay the invalid model with 422. Verify errors, retained input and the corrected value after reload."
        ]
      },
      "overlays" => {
        jobs: {
          edit_in_context: %w[sheet drawer dialog],
          confirm: %w[alert_dialog],
          decision_with_fields: %w[dialog form],
          nearby_controls: %w[popover],
          route_or_trigger: %w[link button],
          invalid_edit: %w[error_summary input]
        },
        rails: {
          index: '<%= bauplan_ui(ui: :link, label: "Edit room", href: edit_room_path(room), frame: "editor") %>',
          target_outside_list: '<%= turbo_frame_tag "editor" %>',
          helper: 'def room_edit(in_frame:); fields = [{ui: :error_summary, focus: true}, {ui: :input, attribute: :name}]; save = {ui: :button, label: "Save room", type: :submit, variant: :primary}; if in_frame; {ui: :sheet, title: "Edit room", open: true, children: fields, footer: [{ui: :button, label: "Cancel", close: true}, save]}; else; {ui: :page, width: :form, header: [{ui: :page_header, title: "Edit room"}], main: fields + [{ui: :cluster, children: [save, {ui: :link, label: "Cancel", href: rooms_path}]}]}; end; end',
          edit: '<% if turbo_frame_request? %><%= turbo_frame_tag "editor" do %><%= bauplan_ui_form(room_edit(in_frame: true), model: @room, scope: [:editor, @room]) %><% end %><% else %><%= bauplan_ui_form(room_edit(in_frame: false), model: @room) %><% end %>',
          invalid: 'render :edit, formats: [:html], status: 422',
          success: 'if turbo_frame_request?; render turbo_stream: [turbo_stream.replace(helpers.dom_id(@room), method: :morph, partial: "rooms/room", locals: {room: @room}), turbo_stream.replace("editor", html: helpers.turbo_frame_tag("editor"))]; else; redirect_to rooms_path, status: 303; end',
          recipe: 'bundle exec bauplan-ui -r "$(bundle show bauplan_ui)/examples/decision_dialog.rb" example decision_dialog',
          reuse: "For decisions with fields adapt the recipe. For confirmation bind alert_dialog accept:."
        },
        checks: [
          "Load Turbo and bauplan-ui.js. Use rooms/_room.html.erb for each row, with dom_id(room) on its root. Branch on the save result in update. A frame redirect leaves the list stale.",
          "In Capybara open 'Edit room' within a row; check 422, retained input, focus after Escape or save, and updated list text without reload. Visit edit directly; test validation, save and Cancel without a frame."
        ]
      },
      "actions" => {
        jobs: {
          navigate_or_activate: %w[link button],
          submit_without_javascript: %w[form],
          menu_decision: %w[dropdown_menu alert_dialog],
          contextual_help: %w[text]
        },
        rails: {
          interaction: ACTION_CONTRACT.slice(:activation, :navigation, :mutation, :conflicts, :menu),
          navigate: 'bauplan_ui(ui: :link, label: "Rooms", href: rooms_path)',
          stimulus: 'bauplan_ui(ui: :button, label: "Edit", accessible_label: "Edit #{room.name} room", action: "rooms#edit", params: {id: room.id.to_s})',
          mutate: 'bauplan_ui(ui: :button, label: "Archive room", href: archive_room_path(room), method: :patch, confirm: "Archive this room?")',
          help: 'bauplan_ui(ui: :text, id: "save-note", text: "Changes apply to all drawings.")',
          submit: 'bauplan_ui(ui: :button, type: :submit, label: "Save room", described_by: "save-note")',
          reserved_aria: RESERVED.fetch(:aria),
          context: 'Do not set reserved aria keys or bpu-* directly. On a button, accessible_label: adds context and must contain the visible label. For icon_only: true use label: alone. Set described_by: to one existing help ID. For live status use {ui: :text, text: "Saved", aria: {live: "polite"}}.'
        },
        checks: [
          "Mount the Stimulus controller, include Rails csrf_meta_tags and authorize mutations on the server. Keep destructive actions in separate forms. A plain button does not submit.",
          "Use Capybara click_link for GET navigation, click_button for actions. Scope repeated labels with within or set Capybara.enable_aria_label = true to match aria-label. Verify the record changed, not just the toast."
        ]
      }
    }.freeze

    def self.fetch(*args)
      workflow = args.first
      unless args.one? && WORKFLOWS.key?(workflow)
        BauplanUI.fail_at("$", "expected guide #{WORKFLOWS.keys.join('|')}")
      end
      guide = WORKFLOWS.fetch(workflow)
      summaries = BauplanUI.summaries
      names = guide.fetch(:jobs).values.flatten.uniq
      components = names.to_h { |name| [name, summaries.fetch(name)] }
      {workflow: workflow, **guide, components: components, lookup: LOOKUP}
    end
  end
end
