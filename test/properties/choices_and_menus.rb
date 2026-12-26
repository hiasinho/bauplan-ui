# frozen_string_literal: true
require "cgi"

module BauplanUIProperties
  # The opening tags of a fragment, as name => unescaped value hashes.
  def self.tags(html, name)
    html.scan(/<#{name}\b([^>]*)>/).map do |attributes,|
      attributes.scan(/\s([^\s=\/>]+)(?:="([^"]*)")?/).to_h { |key, value| [key, CGI.unescapeHTML(value.to_s)] }
    end
  end

  VALUES = ["a", "0", "false", "two words", "a&b", "<x>", "\"q\"", "界"].freeze
  blank_options = TreeGen::BLANK_OPTIONS

  # The browser predicate is covered by the module tests; this is what the markup hands to it.
  if TreeGen::SOURCES.include?("radio_group")
    property :choice_sources, "a radio_group or native_select drives a conditional by equals, never by checked, and the markup keeps each value",
      generate: lambda { |draw|
        ui = draw.bool ? "native_select" : "radio_group"
        values = Array.new(draw.int(1, 4)) { draw.pick(VALUES) }.uniq
        values.unshift("") if ui == "native_select" && blank_options && draw.bool
        {"ui" => ui, "values" => values, "value" => draw.bool ? draw.pick(values) : nil,
         "equals" => draw.pick(values + ["", "absent"]), "after" => draw.bool, "wrapped" => draw.bool}
      },
      check: lambda { |input|
        values = input.fetch("values")
        source = {"ui" => input.fetch("ui"), "label" => "Delivery", "name" => "delivery", "id" => "delivery",
                  "options" => values.map { |value| {"value" => value, "label" => value.empty? ? "Any" : value} }}
        source["value"] = input["value"] if input["value"]
        section = {"ui" => "conditional", "source" => "delivery", "equals" => input.fetch("equals"),
                   "children" => [{"ui" => "input", "label" => "Slot", "name" => "slot"}]}
        section = {"ui" => "card", "title" => "Slot", "children" => [section]} if input["wrapped"]
        children = input["after"] ? [section, source] : [source, section]
        html = BauplanUI.render("ui" => "stack", "children" => children)

        fieldset = tags(html, "fieldset").select { |tag| tag.key?("data-bpu-source") }
        ensure!(fieldset.map { |tag| tag.values_at("data-bpu-source", "data-bpu-equals") } == [["delivery", input["equals"]]]) { "conditional attributes: #{fieldset}" }
        ensure!(!fieldset.first.key?("disabled") && !fieldset.first.key?("hidden"), "the server closed the section")
        owner = tags(html, input["ui"] == "radio_group" ? "fieldset" : "select").select { |tag| tag["id"] == "delivery" }
        ensure!(owner.length == 1, "the source id is not on the #{input["ui"]}")
        if input["ui"] == "radio_group"
          radios = tags(html, "input").select { |tag| tag["type"] == "radio" }
          ensure!(radios.map { |tag| tag["value"] } == values) { "radio values: #{radios}" }
          ensure!(radios.select { |tag| tag.key?("checked") }.map { |tag| tag["value"] } == [input["value"]].compact) { "checked radios: #{radios}" }
        else
          options = tags(html, "option")
          ensure!(options.map { |tag| tag["value"] } == values) { "option values: #{options}" }
          ensure!(options.select { |tag| tag.key?("selected") }.map { |tag| tag["value"] } == [input["value"]].compact) { "selected options: #{options}" }
        end

        checked = JSON.parse(JSON.generate(children)).each do |child|
          node = child["ui"] == "card" ? child["children"].first : child
          node.delete("equals") && node["checked"] = true if node["ui"] == "conditional"
        end
        error = failure_of("ui" => "stack", "children" => checked) { |copy| BauplanUI.render(copy) }
        ensure!(error && error.path.end_with?(".source")) { "checked: on a #{input["ui"]} gave #{error ? error.message : "no error"}" }
      }
  end

  if blank_options
    property :blank_option, "a native_select option with an empty value is selectable and excludes the combinations that would hide it",
      generate: lambda { |draw|
        {"at" => draw.int(0, 2), "value" => draw.pick([nil, "", "a"]), "placeholder" => draw.bool,
         "required" => draw.bool, "grouped" => draw.bool}
      },
      check: lambda { |input|
        options = [{"value" => "a", "label" => "A"}, {"value" => "b", "label" => "B"}]
        blank = {"value" => "", "label" => "Any"}
        blank["group"] = "Other" if input["grouped"]
        at = input.fetch("at")
        options.insert(at, blank)
        node = {"ui" => "native_select", "label" => "Kind", "name" => "kind", "options" => options}
        node["value"] = input["value"] if input["value"]
        node["placeholder"] = "Choose" if input["placeholder"]
        node["required"] = true if input["required"]

        wrong = ("$.placeholder" if input["placeholder"]) || ("$.required" if input["required"] && (at.positive? || input["grouped"]))
        error = failure_of(JSON.parse(JSON.generate(node))) { |copy| BauplanUI.render(copy) }
        if wrong
          ensure!(error && error.path == wrong) { "expected #{wrong}, got #{error ? error.message : "no error"}" }
          next
        end
        ensure!(!error) { error.message }
        rendered = tags(BauplanUI.render(node), "option")
        ensure!(rendered.map { |tag| tag["value"] } == options.map { |o| o["value"] }) { "option values: #{rendered}" }
        ensure!(rendered.select { |tag| tag.key?("selected") }.map { |tag| tag["value"] } == [input["value"]].compact) { "selected: #{rendered}" }
      }
  end

  menu_items = defined?(BauplanUI::OVERLAY_ITEMS) && BauplanUI::OVERLAY_ITEMS.dig(:list, :optional)
  if menu_items && %i[data checked dialog].all? { |key| menu_items.key?(key) }
    property :menu_item_bindings, "a menu item takes one coherent mix of data, checked, dialog and bindings; command items take none of the first three",
      generate: lambda { |draw|
        {"menu" => draw.pick(%w[dropdown_menu context_menu menubar command]), "checked" => draw.pick([nil, false, true]),
         "dialog" => draw.bool, "binding" => draw.pick(%w[none href action mutation]),
         "data" => draw.pick([nil, "qa", "action", "bpu-value"]), "disabled" => draw.bool}
      },
      check: lambda { |input|
        menu, binding, data, checked = input.values_at("menu", "binding", "data", "checked")
        item = {"label" => "Rename"}
        item["checked"] = checked unless checked.nil?
        item["dialog"] = "rename-dialog" if input["dialog"]
        item["data"] = {data => "row#pick"} if data
        item["disabled"] = true if input["disabled"]
        item.merge!({"href" => {"href" => "/rows/1"}, "action" => {"action" => "row#open"},
                     "mutation" => {"href" => "/rows/1", "method" => "delete"}}.fetch(binding, {}))
        tree = Schema.copy(BauplanUI.catalog.fetch(menu).fetch("example"))
        tree["menus"] = tree["menus"].take(1) if menu == "menubar"
        holder, path = menu == "menubar" ? [tree["menus"].first, "$.menus[0].items[0]"] : [tree, "$.items[0]"]
        holder["items"] = [item]

        bound = binding != "none"
        rejected = if menu == "command" && (data || !checked.nil? || input["dialog"]) then true
                   else
                     data == "bpu-value" || (data == "action" && bound) ||
                       (input["dialog"] && (bound || !checked.nil? || data == "action")) ||
                       (!checked.nil? && %w[href mutation].include?(binding))
                   end
        error = failure_of(Schema.copy(tree)) { |copy| BauplanUI.render(copy) }
        if rejected
          ensure!(error && error.path.start_with?(path)) { "expected a rejection under #{path}, got #{error ? error.message : "none"} for #{item}" }
          ensure!(!BauplanUI.diagnose(Schema.copy(tree)).empty?) { "diagnose accepts #{item}" }
          next
        end
        ensure!(!error) { "#{error.message} for #{item}" }
        html = BauplanUI.render(tree)
        found = html.scan(/<(?:a|button)\b[^>]*>/).flat_map { |tag| tags(tag, "(?:a|button)") }
          .select { |tag| tag["class"].to_s.split.include?("bpu-menu-item") }
        ensure!(found.length == 1, "no single menu item")
        tag = found.first
        role = menu == "command" ? "option" : (checked.nil? ? "menuitem" : "menuitemcheckbox")
        ensure!(tag["role"] == role && tag["aria-checked"] == checked&.to_s) { "role or checked state: #{tag}" }
        opens = input["dialog"] && !input["disabled"]
        ensure!(tag["data-bpu-dialog"] == (opens ? "rename-dialog" : nil) && tag["aria-haspopup"] == (opens ? "dialog" : nil)) { "dialog reference: #{tag}" }
        ensure!(tag["data-qa"] == "row#pick") { "authored data was dropped: #{tag}" } if data == "qa"
        ensure!(!tag.key?("data-action"), "a disabled item keeps its authored action") if data == "action" && input["disabled"]
      }
  end

  # Layouts and text take hidden: from the server; the root element carries it and nothing else moves.
  hideable = BauplanUI.registry.select { |name, spec| (spec[:kind] == :layout || name == "text") && spec[:optional].key?(:hidden) }.keys.sort
  unless hideable.empty?
    property :hidden_nodes, "hidden: puts the hidden attribute on the root of a layout or text and changes nothing else",
      generate: ->(draw) { {"ui" => draw.pick(hideable)} },
      check: lambda { |input|
        node = Schema.copy(BauplanUI.catalog.fetch(input.fetch("ui")).fetch("example")).except("hidden")
        root = ->(html) { html[/\A<[^>]*>/] }
        attribute = /\shidden(?:="[^"]*")?(?=[\s\/>])/
        plain = BauplanUI.render(Schema.copy(node))
        shown = BauplanUI.render(Schema.copy(node).merge("hidden" => false))
        hidden = BauplanUI.render(Schema.copy(node).merge("hidden" => true))
        ensure!(shown == plain, "hidden: false changes the markup")
        ensure!(root.call(hidden).match?(attribute) && !root.call(plain).match?(attribute)) { "root: #{root.call(hidden)}" }
        ensure!(hidden.sub(attribute, "") == plain, "hidden: true changes more than the attribute")
      }
  end
end
