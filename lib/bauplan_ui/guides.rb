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
          composition: "Rails Helper#bauplan_ui blocks replace the listed slot with nonblank output. Stack blocks cannot use dividers: true. Other slots stay typed; return nodes from helpers, not HTML.",
          reuse: "Register typed recipes once with BauplanUI.compose, description: and example:."
        },
        checks: [
          "Use app_shell for a page with navigation, sidebar for direct children, or page inside a main. Shell mode: :embedded avoids a second main.",
          "Test loading, empty and error states. A narrow master_detail stacks master before detail.",
          "Check focus and long labels on phone and desktop. Scope repeated links in Capybara."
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
          opt_in: 'Set <body class="bpu" data-bpu-fields> once in your layout to style ordinary Rails form helpers, including select_tag. Keep the default Rails builder; use BauplanUI::FormBuilder per form for bound BauplanUI helpers.',
          native: <<~'ERB'.strip,
            <%= form_with url: rooms_path, method: :get, id: "room-filters" do %>
              <%= bauplan_ui ui: :stack do %>
                <%= label_tag :time_zone, "Time zone" %>
                <%= select_tag :time_zone, options_for_select(@time_zones) %>
                <%= submit_tag "Filter rooms" %>
              <% end %>
            <% end %>
          ERB
          choices: 'Use [label, value] pairs in @time_zones, e.g. ["Eastern Time (US & Canada)", "America/New_York"] and ["New York", "America/New_York"]. Rails preserves both labels; typed native_select requires distinct values.',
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
          binding: "Use f.input :name or attribute: :name in a bound tree. Rails supplies the name, ID, value, label and errors. f.bauplan_ui binds a tree without opening another form.",
          external: '<%= bauplan_ui ui: :input, label: "Room name", name: "q", form: "room-filters" %>',
          form_owner: "Keep forms separate. A typed input, native_select or textarea can target a sibling form by id, as in external above. Give the unbound control its own name:."
        },
        checks: [
          "Authorize choices, permit fields explicitly and enforce conditions on the server, including without JavaScript.",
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
          choice: 'Use the frame for routed edits. The dialog is an alternative outside a frame; invalid saves render the full edit page. Footer submitters reference the form id. On dialog, sheet and drawer use dialog_data: {action: "close->editor#restore"} for native dialog hooks; data: targets the wrapper.'
        },
        checks: [
          "Load Turbo and bauplan-ui.js. Render rooms/_room.html.erb for each row with dom_id(room) on its root. On 422 render the same frame and invalid model. A frame redirect leaves the list stale.",
          "In Capybara check 422, retained input, focus after Escape or save, and the changed row without a reload. Test direct edit and Cancel without a frame."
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
