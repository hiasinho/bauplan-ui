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
          existing_main: %w[page],
          record_list_with_states: %w[index],
          compare_loaded_records: %w[data_table],
          grouped_preferences: %w[settings],
          simultaneous_list_and_record: %w[master_detail],
          inspector_beside_work: %w[dock],
          shareable_views: %w[segment_nav]
        },
        rails: {
          helper: 'def rooms_screen(rooms); rows = rooms.map { |r| [{ui: :link, label: r.name, href: edit_room_path(r)}] }; {ui: :index, title: "Rooms", headers: ["Room"], rows: rows.presence, message: "No rooms yet"}.compact; end',
          view: '<%= bauplan_ui(rooms_screen(@rooms)) %>',
          layout: '<%= bauplan_ui ui: :app_shell, mode: :page, brand: {title: "Studio"}, label: "Workspace", groups: [{links: [{label: "Rooms", href: rooms_path}]}] do %><%= yield %><% end %>',
          local_search: <<~'ERB'.strip,
            <%= bauplan_ui ui: :data_table, label: "Members", presentation: :adaptive,
              columns: [{key: "name", label: "Name"}, {key: "role", label: "Role", searchable: false}, {key: "actions", label: "Actions", searchable: false, sortable: false}],
              rows: [[{value: "Lee", search_text: "Amina Lee", content: {ui: :link, label: "Amina Lee (pending)", href: "/members/7"}}, {value: "Owner"}, {value: "", content: {ui: :link, label: "Edit member", href: "/members/7/edit"}}]] %>
          ERB
          choose_search: "Local search checks loaded rows; search_text: replaces a cell's match text. For database-wide or shareable search use a GET form (guide forms) in Rails; set search: false.",
          body_slots: RAILS_BODIES,
          composition: "A nonblank block replaces the listed slot (stack without dividers). Other slots stay typed. Dock keeps a panel alongside work; segment_nav uses GET links, not tabs for in-page panels.",
          reuse: "Register BauplanUI.compose once with description: and example:."
        },
        checks: [
          "Use page within an existing main; use mode: :embedded for a nested shell.",
          "Test empty, error and narrow open states; check focus and long labels in Capybara."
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
          opt_in: 'Set <body class="bpu" data-bpu-fields> in the layout to style Rails helpers. Opt into BauplanUI::FormBuilder per form, not globally.',
          native: <<~'ERB'.strip,
            <%= form_with url: rooms_path, method: :get, id: "room-filters" do %>
              <%= bauplan_ui ui: :stack do %>
                <%= label_tag :time_zone, "Time zone" %>
                <%= select_tag :time_zone, options_for_select(@time_zones) %>
                <%= submit_tag "Filter rooms" %>
              <% end %>
            <% end %>
          ERB
          choices: 'Use [label, value] pairs in @time_zones, e.g. ["Eastern Time (US & Canada)", "America/New_York"] and ["New York", "America/New_York"]. Typed native_select requires distinct values.',
          builder: <<~'ERB'.strip,
            <%= form_with model: @room, builder: BauplanUI::FormBuilder do |f| %>
              <%= bauplan_ui ui: :stack do %>
                <%= f.error_summary %>
                <%= f.input :name %>
                <%= f.submit "Save room" %>
              <% end %>
            <% end %>
          ERB
          model: '<%= bauplan_ui_form({ui: :stack, children: [{ui: :error_summary}, {ui: :input, attribute: :name}, {ui: :button, type: :submit, label: "Save room"}]}, model: @room) %>',
          binding: "Rails supplies the name, ID, value, label and errors. f.bauplan_ui binds a tree without opening another form.",
          external: '<%= bauplan_ui ui: :input, label: "Room name", name: "q", form: "room-filters" %>',
          form_owner: "Keep forms separate. Give an external input, native_select or textarea its own name: and target the form by ID.",
          drafts: "For background Turbo morphs, load bauplan-ui.js and use data: {preserve_draft: true} on a form with a stable ID and action. Mark single-target replace/update morph streams with data-preserve-draft, not save or validation responses. For multi-step forms, draft handoffs, error focus and stale choices use guide workflows."
        },
        checks: [
          "Choose what saves independently. Authorize choices, permit fields explicitly and enforce conditions on the server, including without JavaScript.",
          "In Capybara use visible labels. Verify 422 retains input and displays errors, then correct the field, save and reload."
        ]
      },
      "overlays" => {
        jobs: {
          edit_in_context: %w[sheet drawer dialog],
          confirm: %w[alert_dialog],
          nearby_controls: %w[popover popover_panel],
          route_or_trigger: %w[link button]
        },
        rails: {
          index: '<%= bauplan_ui(ui: :link, label: "Edit room", href: edit_room_path(room), frame: "editor") %>',
          target_outside_list: '<%= turbo_frame_tag "editor" %>',
          helper: 'def room_footer(form_id); [{ui: :button, label: "Cancel", close: true}, {ui: :button, label: "Save room", type: :submit, form: form_id, variant: :primary}]; end',
          form: <<~'ERB'.strip,
            <%# app/views/rooms/_form.html.erb %>
            <%= form_with model: @room, id: form_id, builder: BauplanUI::FormBuilder do |f| %>
              <%= bauplan_ui ui: :stack do %>
                <%= f.error_summary focus: true %>
                <%= f.input :name %>
                <% unless form_id %>
                  <%= f.submit "Save room" %>
                  <%= link_to "Cancel", rooms_path %>
                <% end %>
              <% end %>
            <% end %>
          ERB
          edit: <<~'ERB'.strip,
            <% if turbo_frame_request? %>
              <%= turbo_frame_tag "editor" do %>
                <% form_id = dom_id(@room, :sheet) %>
                <%= bauplan_ui ui: :sheet, title: "Edit room", open: true, footer: room_footer(form_id) do %>
                  <%= render "rooms/form", form_id: form_id %>
                <% end %>
              <% end %>
            <% else %>
              <%= bauplan_ui ui: :page, width: :form, header: [{ui: :page_header, title: "Edit room"}] do %>
                <%= render "rooms/form", form_id: nil %>
              <% end %>
            <% end %>
          ERB
          dialog: <<~'ERB'.strip,
            <% form_id = dom_id(@room, :dialog) %>
            <%= bauplan_ui ui: :dialog, title: "Rename room", trigger: {ui: :button, label: "Rename room"}, footer: room_footer(form_id) do %>
              <%= render "rooms/form", form_id: form_id %>
            <% end %>
          ERB
          invalid: 'render :edit, formats: [:html], status: 422',
          success: 'if turbo_frame_request?; render turbo_stream: [turbo_stream.replace(helpers.dom_id(@room), method: :morph, partial: "rooms/room", locals: {room: @room}), turbo_stream.replace("editor", html: helpers.turbo_frame_tag("editor"))]; else; redirect_to rooms_path, status: 303; end',
          choice: 'Use a sheet for edits in context; footer submitters target the form ID. Use dialog_data: on the native dialog, popover_data: on popover and dropdown/context menus.',
          separate_triggers: 'For no-JS controls use a labeled popover_panel with a unique id and standalone buttons with popover_target: that ID.'
        },
        checks: [
          "For routed sheets load Turbo and bauplan-ui.js; key rows by dom_id(room). On 422 render the same branch.",
          "In Capybara verify retained input, focus restoration, row updates and direct edit. Check long footer labels on phones."
        ]
      },
      "actions" => {
        jobs: {
          navigate_or_activate: %w[link button],
          record_with_secondary_actions: %w[item],
          submit_without_javascript: %w[form],
          menu_decision: %w[dropdown_menu alert_dialog],
          contextual_help: %w[text]
        },
        rails: {
          interaction: ACTION_CONTRACT.slice(:activation, :navigation, :mutation, :conflicts).merge(
            menu: 'Use current: true on one GET link per menu, checked: for a toggle, dialog: for a separate dialog or form: to submit an external form by ID.'
          ),
          navigate: 'bauplan_ui(ui: :link, label: "Rooms", href: rooms_path)',
          stimulus: 'bauplan_ui(ui: :button, label: "Edit", accessible_label: "Edit #{room.name} room", action: "rooms#edit", params: {id: room.id.to_s})',
          mutate: 'bauplan_ui(ui: :button, label: "Archive room", href: archive_room_path(room), method: :patch, confirm: "Archive this room?")',
          help: 'bauplan_ui(ui: :text, id: "save-note", text: "Changes apply to all drawings.")',
          submit: 'bauplan_ui(ui: :button, type: :submit, label: "Save room", described_by: "save-note")',
          bound_item: 'bauplan_ui(ui: :item, title: room.name, href: edit_room_path(room), primary_data: {"rooms-target" => "editLink"}, trailing: [{ui: :link, label: "Rooms", href: rooms_path}])',
          item_hook: "On bound item, use primary_data: for the anchor or button; data: for the row.",
          reserved_aria: RESERVED.fetch(:aria),
          context: 'An overridden accessible_label: must contain the visible label, detail and badge text. described_by: points to separate help.'
        },
        checks: [
          "Mount Stimulus, include csrf_meta_tags, and authorize mutations server-side. Keep destructive actions in separate forms.",
          "Use Capybara click_link for GET and click_button for actions. Scope repeated labels. Verify the record changed, not just the toast."
        ]
      },
      "workflows" => {
        jobs: {
          single_form_steps: %w[form_steps],
          validation_focus: %w[error_summary],
          stale_choice_fallback: %w[native_select],
          draft_and_handoff: %w[hidden_field button link]
        },
        rails: {
          steps: <<~'ERB'.strip,
            <%= bauplan_ui_form({ui: :stack, children: [
              {ui: :error_summary, focus: true},
              {ui: :form_steps, id: dom_id(@room, :steps), steps: [
                {title: "Details", children: [{ui: :input, attribute: :name},
                  {ui: :native_select, attribute: :floor, options: @floors, unavailable_label: "Retired floor"}]},
                {title: "Confirm", children: [{ui: :textarea, attribute: :notes}, {ui: :hidden_field, attribute: :lock_version}]}
              ], actions: [
                {ui: :button, type: :submit, name: "commit", value: "save", label: "Save room", variant: :primary},
                {ui: :link, label: "Cancel", href: rooms_path}
              ]}
            ]}, model: @room, id: dom_id(@room, :form), data: {focus_errors: true}) %>
          ERB
          single_form: "One Rails form; give form_steps a stable id:. Next and Enter validate the step; Back does not. Put the default submit first in actions. All steps submit together. A 422 opens the first step with errors. Without JS all steps show. For conditional required fields use html: {novalidate: true} on the form and validate in Rails; Next still checks visible fields.",
          handoff: "For cross-route handoffs (e.g. pick/create a record), save permitted fields in an explicit Rails draft tied to actor and record, separate from final write (not preserve_draft or client storage). Cancel restores saved edits; reauthorize draft, choices and lock_version on save.",
          error_focus: "For foreground Turbo 422 page/frame morphs, pair a stable form id: and data: {focus_errors: true} with error_summary focus: true (submit click and field Enter). Omit on autosave; no promise for Turbo Streams.",
          stale_choice: "Bound native_select keeps a saved/submitted choice missing from options: selected so unrelated edits do not overwrite it. Use unavailable_label: (Rails-only text) to name retired choices; validate in Rails.",
          queue: "Revalidate affected queue rows from the server after save: morph/replace changed rows (dom_id) and clear the frame on Turbo Frame edits; redirect 303 on page saves. Surface 409/removed records and restore focus to the trigger or next row/heading."
        },
        checks: [
          "Test with and without JS. In Capybara verify Next/Back, single-line Enter vs submit click (run checkFocus on 422 error_summary after both), summary/invalid step reveal, named submit payload and stale choice retention.",
          "For detours verify Cancel restores every draft field, reload/Back keeps the draft, reauthorization/409 blocks stale writes and queue rows revalidate with focus restored across shared-controller workflows."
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
