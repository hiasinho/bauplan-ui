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
          record_list_with_states: %w[index],
          compare_loaded_records: %w[data_table],
          grouped_preferences: %w[settings settings_layout],
          simultaneous_list_and_record: %w[master_detail]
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
          choose_search: "Local search needs JS and checks loaded rows. search_text: replaces a cell's searchable text, not the match rule. For shareable or database-wide results, query in Rails with a GET form (guide forms) before paging; set search: false.",
          body_slots: RAILS_BODIES,
          composition: "Blocks replace the listed slot with nonblank output (stack without dividers). Other slots stay typed. Use grid for equal panels, columns for unequal regions; group controls with stack, cluster or split.",
          reuse: "Register typed recipes once with BauplanUI.compose, description: and example:."
        },
        checks: [
          "Use app_shell with navigation, page inside an existing main. Shell mode: :embedded avoids a second main.",
          "Test loading, empty and error states, narrow master_detail order and long labels. Check keyboard focus and scope repeated links in Capybara."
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
          nearby_controls: %w[popover],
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
          choice: 'Use a sheet for routed edits in context, a dialog for a short task, a page for multiple steps. Footer submitters reference the form ID. On dialog, sheet and drawer, dialog_data: {action: "close->editor#restore"} targets the native dialog; data: targets the wrapper.'
        },
        checks: [
          "Load Turbo and bauplan-ui.js. Give each rooms/_room root dom_id(room). On 422 render the same branch with the invalid model. A frame redirect leaves the list stale.",
          "Use one primary footer action and a clear Cancel. Check long sheet footer labels and keyboard focus at phone widths. In Capybara verify 422, retained input, focus after Escape or save, the changed row without reload, and direct edit and Cancel."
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
          interaction: ACTION_CONTRACT.slice(:activation, :navigation, :mutation, :conflicts, :menu),
          navigate: 'bauplan_ui(ui: :link, label: "Rooms", href: rooms_path)',
          stimulus: 'bauplan_ui(ui: :button, label: "Edit", accessible_label: "Edit #{room.name} room", action: "rooms#edit", params: {id: room.id.to_s})',
          mutate: 'bauplan_ui(ui: :button, label: "Archive room", href: archive_room_path(room), method: :patch, confirm: "Archive this room?")',
          help: 'bauplan_ui(ui: :text, id: "save-note", text: "Changes apply to all drawings.")',
          submit: 'bauplan_ui(ui: :button, type: :submit, label: "Save room", described_by: "save-note")',
          bound_item: 'bauplan_ui(ui: :item, title: room.name, href: edit_room_path(room), primary_data: {"rooms-target" => "editLink"}, trailing: [{ui: :link, label: "Rooms", href: rooms_path}])',
          item_hook: "Use primary_data: for a bound item's anchor or button, with or without trailing controls. Use data: for the row.",
          reserved_aria: RESERVED.fetch(:aria),
          context: 'Avoid reserved ARIA and bpu-* hooks. accessible_label: must contain the visible label; for icon_only: true use label: alone. described_by: references a help ID. For live status use {ui: :text, text: "Saved", aria: {live: "polite"}}.'
        },
        checks: [
          "Mount the Stimulus controller, include Rails csrf_meta_tags and authorize mutations on the server. Keep destructive actions in separate forms. A plain button does not submit.",
          "Use Capybara click_link for GET navigation, click_button for actions. Scope repeated labels with within or set Capybara.enable_aria_label = true to match aria-label. Verify the record changed, not just the toast."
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
