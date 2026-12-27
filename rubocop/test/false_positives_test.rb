# frozen_string_literal: true
require_relative "test_helper"

class FalsePositivesTest < PluginTest
  # Ruby source for a JSON tree, with symbol keys as application code writes them.
  def literal(value)
    case value
    when Hash then "{#{value.map { |key, item| "#{key.to_s.dump}: #{literal(item)}" }.join(", ")}}"
    when Array then "[#{value.map { |item| literal(item) }.join(", ")}]"
    else value.inspect
    end
  end

  def test_every_shipped_example_is_clean_with_string_and_symbol_keys
    trees = BauplanUI.registry.keys.to_h { |name| [name, BauplanUI.example(name)] }
    %w[catalog settings].each { |name| trees["file_#{name}"] = JSON.parse(File.read(File.join(ROOT, "examples/#{name}.json"))) }
    trees.each_value { |tree| BauplanUI.validate(tree) }
    cases = {}
    trees.each do |name, tree|
      cases[:"#{name}_symbols"] = "BauplanUI.render(#{literal(tree)})"
      cases[:"#{name}_strings"] = "BauplanUI.render(#{tree.inspect})"
    end
    assert_clean cases
  end

  def test_valid_literals_that_look_suspicious
    valid = {
      numeric_enum_integer: '{ui: :grid, columns: 3, children: []}',
      numeric_enum_string: '{ui: :grid, columns: "3", children: []}',
      project_icon_is_not_an_enum: '{ui: :button, label: "Mark", icon: "section-mark"}',
      free_strings: '{ui: :input, label: "variant: loud", value: "true", placeholder: "yes"}',
      attribute_maps: '{ui: :button, label: "x", action: "a#b", params: {ui: "nope", variant: "loud"}, ' \
        'data: {colour: "red", loading: "true"}, aria: {expanded: "false"}}',
      hidden_placeholder: '{ui: :text, text: "", hidden: true}',
      inline_runs: '{ui: :text, text: ["Hello ", {strong: "you"}, {label: "here", href: "/x"}]}',
      inline_link_formatted_label: '{ui: :text, text: ["Read ", {label: ["the ", {strong: "safety"}, " ", {em: "guide"}], href: "/docs"}]}',
      inline_hint_control: '{ui: :input, label: "Email", hint: ["See ", {strong: "team"}, " ", {label: ["policy ", {em: "v2"}], href: "/policy"}]}',
      inline_hint_checkbox: '{ui: :checkbox, label: "Accept", hint: ["Agree to ", {label: [{strong: "terms"}], href: "/terms"}]}',
      inline_hint_fieldset: '{ui: :fieldset, label: "Access", hint: ["Applies to ", {em: "all"}, " ", {label: [{strong: "rooms"}], href: "/rooms"}], children: [{ui: :input, label: "Code"}]}',
      inline_hint_progress: '{ui: :progress, label: "Upload", value: 40, hint: [{strong: "2 of 5"}, " files · ", {label: ["view ", {em: "log"}], href: "/logs/1"}]}',
      inline_option_hint_plain: '{ui: :radio_group, label: "State", name: "state", hint: ["Pick ", {strong: "one"}], options: [{value: "draft", label: "Draft", hint: "Plain option hint"}]}'
    }
    # The icon is registered by the application at boot, which the linter must not run.
    valid.except(:project_icon_is_not_an_enum).each_value { |source| runtime_valid!(source) }
    assert_clean valid.transform_values { |source| "BauplanUI.render(#{source})" }
  end

  def test_helper_and_runtime_keywords_are_not_props
    assert_clean({
      render_scope: 'BauplanUI.render(ui: :button, label: "x", scope: "row_1")',
      helper_scope: 'bauplan_ui(ui: :button, label: "x", scope: @record)',
      helper_positional: 'bauplan_ui({ui: :button, label: "x"}, scope: [:row, @record])',
      validate_allowed: 'BauplanUI.validate(ui: :button, label: "x", allowed: [:action])',
      builder_scope: 'f.bauplan_ui({ui: :button, label: "x"}, scope: "edit")',
      form_options: 'bauplan_ui_form({ui: :stack, children: []}, model: @room, scope: @room, form_scope: :room, ' \
        'url: "/rooms", method: :patch, multipart: true, data: {turbo: false}, html: {class: "x"}, local: true)'
    })
  end

  def test_rails_binding_keys_and_form_only_nodes
    assert_clean({
      nil_upload: 'f.bauplan_ui(ui: :file_upload, attribute: :file, direct_upload: nil)',
      controls: <<~RUBY,
        bauplan_ui_form({ui: :stack, children: [
          {ui: :input, attribute: :email, type: :email, hint: ["See ", {label: ["our ", {strong: "guide"}], href: "/docs"}]},
          {ui: :field, attribute: :name},
          {ui: :textarea, attribute: :notes},
          {ui: :select, attribute: :role, options: @roles},
          {ui: :native_select, attribute: :owner_id, options: User.all, unavailable_label: "Owner unavailable", label_method: :email, value_method: :id},
          {ui: :combobox, attribute: :kind, options: [["Studio", "studio"], ["Lab", "lab"]]},
          {ui: :radio_group, attribute: :state, options: {"draft" => "Draft", "open" => "Open"}},
          {ui: :multi_select, attribute: :tag_ids, options: Tag.all, unavailable_label: "Archived", value_method: :id},
          {ui: :checkbox, attribute: :active, hint: ["Read ", {label: [{em: "terms"}], href: "/terms"}]},
          {ui: :switch, attribute: :public},
          {ui: :date_picker, attribute: :starts_on, attribute_end: :ends_on, mode: :range},
          {ui: :file_upload, attribute: :plans, direct_upload: true},
          {ui: :input, attribute: :photo, type: :file, direct_upload: true},
          {ui: :hidden_field, attribute: :project_id}
        ]}, model: @room)
      RUBY
      nested_attributes: <<~RUBY,
        bauplan_ui_form({ui: :stack, children: [
          {ui: :error_summary, fields: {name: "room_name"}},
          {ui: :fields_for, association: :rooms, gap: :sm, children: [
            {ui: :hidden_field, attribute: :id},
            {ui: :input, attribute: :title},
            {ui: :checkbox, attribute: :_destroy}
          ]}
        ]}, model: @project)
      RUBY
      builder: <<~RUBY,
        form_with(model: @room, builder: BauplanUI::FormBuilder) do |f|
          f.bauplan_ui(ui: :input, attribute: :name)
          f.bauplan_ui(ui: :error_summary)
          f.bauplan_ui(ui: :fields_for, association: :items, children: [{ui: :input, attribute: :title}])
          f.input(:name, colour: "red")
          f.select(:role, @roles, {}, class: "x")
          f.fields_for(:items) { |item| item.text_field :title }
          f.submit "Save", variant: :loud
        end
      RUBY
      rails_helpers: <<~RUBY
        fields_for(:rooms, @rooms, ui: :nope, variant: :loud) { |room| room }
        form_with(model: @room, data: {ui: "nope"}) { |form| form.label :ui }
        button_tag(ui: :nope, variant: :loud)
        content_tag(:div, "x", data: {ui: :nope})
      RUBY
    })
  end

  def test_dynamic_splatted_and_merged_parts_are_skipped
    assert_clean({
      variable: 'bauplan_ui(node)',
      method_call: 'BauplanUI.render(toolbar_tree, scope: "x")',
      constant: 'BauplanUI.render(TOOLBAR)',
      dynamic_component: 'bauplan_ui(ui: kind, colour: "red", variant: :loud)',
      interpolated_component: 'bauplan_ui(ui: "#{kind}_button", colour: "red")',
      conditional_component: 'bauplan_ui(ui: admin? ? :button : :badge, label: "x", variant: :loud)',
      splat_after: 'bauplan_ui(ui: :button, label: "x", variant: :loud, colour: 1, **options)',
      only_splat: 'bauplan_ui(**options)',
      splat_in_hash: 'BauplanUI.render({ui: :button, label: "x", variant: :loud, **options})',
      splat_in_child: 'bauplan_ui(ui: :stack, children: [{ui: :button, variant: :loud, **options}])',
      merged: 'BauplanUI.render({ui: :button, colour: 1}.merge(extra))',
      merged_literal: 'bauplan_ui({ui: :button, variant: :loud}.merge(ui: :card, variant: nil))',
      merged_child: 'bauplan_ui(ui: :stack, children: [{ui: :button, variant: :loud}.merge(extra)])',
      dynamic_key: 'bauplan_ui(ui: :button, label: "x", key => "red")',
      dynamic_values: 'bauplan_ui(ui: :button, label: label, variant: variant_for(@room), size: @size, ' \
        'loading: saving?, disabled: !allowed, full: FULL)',
      interpolated_value: 'bauplan_ui(ui: :button, label: "x", variant: "pri#{suffix}")',
      conditional_value: 'bauplan_ui(ui: :button, label: "x", variant: (main ? :primary : :ghost), loading: busy || false)',
      dynamic_children: 'bauplan_ui(ui: :stack, children: rows)',
      mapped_children: 'bauplan_ui(ui: :stack, children: @rooms.map { |room| room_node(room) })',
      splatted_children: 'bauplan_ui(ui: :stack, children: [*rows])',
      dynamic_records: 'bauplan_ui(ui: :table, label: "x", headers: headers, rows: rows.map { |r| [r] })',
      dynamic_inline_label: 'bauplan_ui(ui: :text, text: [{label: label_runs, href: "/docs"}])',
      dynamic_inline_label_parts: 'bauplan_ui(ui: :text, text: [{label: [prefix, {strong: title}, *more], href: path}])',
      splatted_inline_label_run: 'bauplan_ui(ui: :text, text: [{label: [{label: "inner", href: "/b", **extra}], href: "/a"}])',
      merged_inline_label_run: 'bauplan_ui(ui: :text, text: [{label: [{stong: "x"}.merge(extra)], href: "/a"}])',
      dynamic_key_inline_label_run: 'bauplan_ui(ui: :text, text: [{label: [{key => "x"}], href: "/a"}])',
      inline_helper_in_hint: 'bauplan_ui(ui: :input, label: "Email", hint: BauplanUI.inline(t(".hint"), guide: {label: ["the ", {strong: "guide"}], href: "/docs"}))',
      inline_helper_in_label: 'bauplan_ui(ui: :text, text: [{label: BauplanUI.inline(t(".link"), term: {strong: "v2"}), href: "/docs"}])',
      block_pass: 'bauplan_ui(node, &block)'
    })
  end

  def test_unrelated_hashes_and_calls_are_ignored
    bad = '{ui: :buton, colour: "red", variant: :loud}'
    assert_clean({
      assignment: "NODE = #{bad}\nnode = #{bad}",
      method_return: "def node\n  #{bad}\nend",
      other_call: "render(json: #{bad})\nredirect_to root_path, ui: :nope\nlogger.info(#{bad})",
      other_receiver: "Charts.render(#{bad})\nrecord.validate(#{bad})\nview.render(#{bad})",
      namespaced_constant: "Legacy::BauplanUI.render(#{bad})\nLegacy::BauplanUI.validate(#{bad})",
      theme_validator: "BauplanUI::Theme.validate(#{bad})",
      registration_example: 'BauplanUI.compose(:floor_marker, kind: :action, example: {ui: :floor_marker, colour: 1}) { |p| p }',
      inline: 'BauplanUI.inline(t("x"), ui: {strong: "y"})',
      model_validation: 'validates :ui, inclusion: {in: %w[buton]}'
    })
  end
end
