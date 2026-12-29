# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require "open3"
require "rbconfig"
require "tempfile"
require_relative "../lib/bauplan_ui"

class CompactConstraintsTest < Minitest::Test
  def constraints(name) = BauplanUI.contract(name, compact: true).fetch(:constraints)

  def cli(*args)
    out, err, status = Open3.capture3(RbConfig.ruby, File.join(BauplanUI::ROOT, "bin/bauplan-ui"), *args)
    assert status.success?, err
    assert_equal 1, out.lines.length
    JSON.parse(out)
  end

  def test_cli_button_rules_only_supplement_the_existing_entry
    compact = cli("contract", "button", "--compact")
    hints = compact.fetch("constraints")
    full = JSON.parse(JSON.generate(BauplanUI.contract(:button)))
    assert_equal full.dig("components", "button"), compact.except("name", "constraints")
    refute BauplanUI.schema(:button).dig("$defs", "button", "properties").key?("constraints")
    assert_equal full.dig("reserved", "data"), hints.dig("reserved", "data", "keys")
    assert_equal full.dig("reserved", "aria"), hints.dig("reserved", "aria", "keys")
    assert_equal "bpu-", hints.dig("reserved", "data", "prefix")
    assert_equal({"label" => "accessible_label", "describedby" => "described_by"}, hints.dig("reserved", "aria", "use_props"))
    assert_equal ["$.action"], hints.dig("data_action_conflicts", "$.data.action")
    assert_match(/non-GET method conflicts/, hints.fetch("data_action_exception"))
    assert_equal "$.data.action", assert_raises(BauplanUI::Invalid) {
      BauplanUI.validate(ui: :button, label: "Save", action: "editor#save", data: {action: "editor#audit"})
    }.path
    BauplanUI.validate(ui: :button, label: "Save", type: :submit, data: {action: "editor#audit"})
  end

  def test_turbo_data_conflicts_follow_the_declared_interaction
    rule = cli("contract", "button", "--compact").dig("constraints", "data_turbo_conflicts", "$.data")
    assert_equal %w[href action], rule.fetch("with")
    assert_equal %w[turbo-method turbo-confirm turbo-frame], rule.fetch("keys")
    assert_equal({"turbo-method" => "method", "turbo-confirm" => "confirm", "turbo-frame" => "frame"}, rule.fetch("use_props"))
    assert_match(/turbo-frame.*GET href without frame/, rule.fetch("except"))
    button = {ui: :button, label: "Edit", href: "/rooms"}
    rule.fetch("keys").each do |key|
      data = {key => key == "turbo-method" ? "delete" : "editor"}
      conflicts = [button.merge(method: :delete), button.except(:href).merge(action: "room#edit"), button.merge(frame: "detail")]
      conflicts << button unless key == "turbo-frame"
      conflicts.each do |node|
        error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(node.merge(data: data)) }
        assert_equal "$.data.#{key}", error.path
      end
      BauplanUI.validate(button.merge(data: data)) if key == "turbo-frame"
      BauplanUI.validate(button.except(:href).merge(data: data))
    end
    assert_equal({"turbo-frame" => :frame}, constraints(:pagination).dig(:data_turbo_conflicts, "$.data", :use_props))
  end

  def test_nested_menu_conflicts_agree_with_runtime_but_command_items_do_not_take_data
    hints = constraints(:menubar)
    item = "$.menus[].items[]"
    assert_equal ["$.data", "#{item}.data"], hints.dig(:reserved, :data, :paths)
    assert_equal %w[href action dialog form].map { |prop| "#{item}.#{prop}" }, hints.dig(:data_action_conflicts, "#{item}.data.action")
    assert_equal %i[href action form], hints.dig(:data_turbo_conflicts, "#{item}.data", :with)
    assert_equal ["$.data"], constraints(:command).dig(:reserved, :data, :paths)
    refute constraints(:command).key?(:data_action_conflicts)
    refute constraints(:command).key?(:data_turbo_conflicts)
    menu = {ui: :menubar, label: "File", menus: [{label: "Edit", items: [{label: "Copy", dialog: "notice", data: {action: "editor#copy"}}]}]}
    assert_equal "$.menus[0].items[0].dialog", assert_raises(BauplanUI::Invalid) { BauplanUI.validate(menu) }.path
    entry = menu.dig(:menus, 0, :items, 0)
    entry[:data] = {"turbo-confirm" => "Copy?"}
    BauplanUI.validate(menu)
    entry.delete(:dialog)
    entry[:form] = "copy"
    assert_equal "$.menus[0].items[0].form", assert_raises(BauplanUI::Invalid) { BauplanUI.validate(menu) }.path
    entry.delete(:form)
    entry[:href] = "/copy"
    assert_equal "$.menus[0].items[0].data.turbo-confirm", assert_raises(BauplanUI::Invalid) { BauplanUI.validate(menu) }.path
  end

  def test_badge_actions_are_reserved_only_on_the_badge
    {button: "$.badge.data", accordion: "$.items[].badge.data", collapsible: "$.badge.data"}.each do |name, path|
      assert_equal({path => ["action"]}, constraints(name).dig(:reserved, :data, :additional_keys))
    end
    refute_includes constraints(:button).dig(:reserved, :data, :keys), "action"
  end

  def test_record_option_aliases_cannot_have_equal_values
    options = cli("contract", "native_select", "--compact").dig("constraints", "options")
    assert_equal "value", options.fetch("unique_by")
    assert_match(/different labels/i, options.fetch("aliases"))
    %i[native_select combobox radio_group toggle_group multi_select].each do |ui|
      assert_equal :value, constraints(ui).dig(:options, :unique_by), ui.to_s
      assert_equal options.fetch("aliases"), constraints(ui).dig(:options, :aliases)
      name = ui == :multi_select ? "materials[]" : "material"
      node = {ui: ui, label: "Material", name: name, options: [{value: "ply", label: "Plywood"}, {value: "ply", label: "Ply"}]}
      error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(node) }
      assert_equal "$.options", error.path
      assert_match(/unique/, error.detail)
      node[:options].last[:value] = "ply-alias"
      BauplanUI.validate(node)
    end
    %i[select segments].each { |ui| refute constraints(ui).key?(:options) }
  end

  def test_model_summary_hint_supplements_standalone_requirements
    summary = cli("contract", "error_summary", "--compact")
    assert_equal %w[title errors], summary.fetch("required").keys
    hint = summary.dig("constraints", "rails", "model_errors")
    assert_includes hint, BauplanUI::FORM_CONTRACT.fetch(:error_summary)
    assert_match(/bound form/i, hint)
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :error_summary) }
  end

  def test_attribute_targets_match_the_rendered_elements
    targets = {
      native_select: [:select, "select", :select, "select"],
      combobox: [:search_input, 'input[role="combobox"]', :search_input, 'input[role="combobox"]'],
      date_picker: [:start_date_input, 'input[type="date"]', :picker_wrapper, ".bpu-picker"],
      radio_group: [:fieldset, "fieldset", :fieldset, "fieldset"],
      dialog: [:overlay_wrapper, ".bpu-dialog", :overlay_wrapper, ".bpu-dialog"],
      dropdown_menu: [:overlay_wrapper, ".bpu-overlay", :overlay_wrapper, ".bpu-overlay"],
      sidebar: [:sidebar_shell, ".bpu-sidebar", :sidebar_shell, ".bpu-sidebar"],
      app_shell: [:sidebar_shell, ".bpu-sidebar", :sidebar_shell, ".bpu-sidebar"]
    }
    targets.each do |name, (id_target, id_selector, data_target, data_selector)|
      expected = {id: id_target, data: data_target}
      expected[:dialog_data] = :dialog if name == :dialog
      expected[:popover_data] = :popover if name == :dropdown_menu
      assert_equal expected, constraints(name).fetch(:attribute_targets), name.to_s
      tree = BauplanUI.example(name).merge("id" => "chosen", "data" => {"marker" => "yes"})
      doc = Nokogiri::HTML5.fragment(BauplanUI.render(tree))
      assert doc.at_css("#{id_selector}#chosen"), name.to_s
      assert doc.at_css("#{data_selector}[data-marker='yes']"), name.to_s
    end
  end

  def test_dialog_data_is_reserved_and_targets_only_the_native_dialog
    %w[dialog sheet drawer].each do |name|
      compact = cli("contract", name, "--compact")
      assert_equal "attrs", compact.dig("optional", "dialog_data")
      assert_equal({"id" => "overlay_wrapper", "data" => "overlay_wrapper", "dialog_data" => "dialog"},
        compact.dig("constraints", "attribute_targets"))
      assert_equal ["$.data", "$.dialog_data"], compact.dig("constraints", "reserved", "data", "paths")
      tree = BauplanUI.example(name).merge("data" => {"marker" => "wrapper"}, "dialog_data" => {"marker" => "panel"})
      doc = Nokogiri::HTML5.fragment(BauplanUI.render(tree))
      assert doc.at_css('[data-marker="wrapper"] dialog[data-marker="panel"]'), name
      assert_nil doc.at_css('dialog[data-marker="wrapper"]'), name
      error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(tree.merge("dialog_data" => {"bpu-hidden" => "true"})) }
      assert_equal "$.dialog_data.bpu-hidden", error.path
    end
  end

  def test_rails_hints_are_only_for_supported_nodes
    bodies = BauplanUI.registry.keys.filter_map do |name|
      slot = BauplanUI.contract(name, compact: true).dig(:constraints, :rails, :body_slot)
      [name, slot] if slot
    end.to_h
    assert_equal BauplanUI::RAILS_BODIES, bodies
    assert_equal({dividers: true}, constraints(:stack).dig(:rails, :body_excludes))
    BauplanUI::FORM_CONTROLS.each do |name|
      assert_equal({property: "attribute", replaces: :name}, constraints(name).dig(:rails, :binding), name)
      refute BauplanUI.registry.fetch(name).fetch(:optional).key?(:attribute)
    end
    %i[calendar drawer form slider].each { |name| refute constraints(name).key?(:rails), name.to_s }
    assert_equal ["$.data"], constraints(:hidden_field).dig(:reserved, :data, :paths)
    refute constraints(:hidden_field).fetch(:reserved).key?(:aria)
  end

  def test_project_contract_follows_schema_not_renderer_guesses
    Tempfile.create(["compact-constraints", ".rb"]) do |file|
      file.write <<~RUBY
        BauplanUI.register :compact_custom, kind: :control, optional: {
          data: :attrs, dialog_data: :attrs, options: {list: {record: {value: :text, label: :text}}},
          items: {list: {record: {label: :text}, optional: {action: :action, data: :attrs}}}
        } do |n|
          div(**attrs(n)) { plain 'Project control' }
        end
        BauplanUI.register(:compact_plain, kind: :content) { |_| span { plain 'Plain' } }
        BauplanUI.compose(:compact_recipe, kind: :action) { |_| {ui: :button, label: 'Save'} }
        BauplanUI.register_opener(:compact_opener) { |n| plain n[:label] }
      RUBY
      file.flush
      compact = ->(name) { cli("-r", file.path, "contract", name, "--compact") }
      custom = compact.call("compact_custom").fetch("constraints")
      assert_equal ["$.data"], custom.dig("reserved", "data", "paths")
      refute custom.fetch("reserved").key?("aria")
      assert_equal({"$.items[].data.action" => ["$.items[].action"]}, custom.fetch("data_action_conflicts"))
      turbo = custom.dig("data_turbo_conflicts", "$.items[].data")
      assert_equal ["action"], turbo.fetch("with")
      refute turbo.key?("use_props")
      refute turbo.key?("except")
      %w[attribute_targets rails options].each { |key| refute custom.key?(key), key }
      refute compact.call("compact_plain").key?("constraints")
      assert_equal({"id" => "expanded_node", "data" => "expanded_node"}, compact.call("compact_recipe").dig("constraints", "attribute_targets"))
      assert_equal({"id" => "button", "data" => "button"}, compact.call("compact_opener").dig("constraints", "attribute_targets"))
    end
  end
end
