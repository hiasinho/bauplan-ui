# frozen_string_literal: true

require "minitest/autorun"
require "active_model"
require "action_view"
require "action_view/helpers"
require "nokogiri"
require "tmpdir"
require "phlex-rails" if ENV["BAUPLAN_UI_PHLEX_RAILS"] == "1"
require_relative "../lib/bauplan_ui"

class RailsBodyTest < Minitest::Test
  HOSTILE = %q{"><script>alert(1)</script>&amp;}
  SHELL = {ui: :app_shell, brand: {title: "Sheet 7"}, label: "Project",
           groups: [{links: [{label: "Drawings", href: "/drawings"}]}]}.freeze
  SIDEBAR = SHELL.merge(ui: :sidebar).freeze

  class Drawing
    include ActiveModel::Model
    attr_accessor :id, :title
    validates :title, presence: true
    def persisted? = !!id
  end

  def setup
    @view = extend_view(ActionView::Base.with_empty_template_cache.empty)
  end

  def extend_view(view)
    view.extend(BauplanUI::Helper)
    view.define_singleton_method(:protect_against_forgery?) { false }
    view
  end

  def erb(source, view: @view, **locals) = view.render(inline: source, locals: locals)
  def parse(html) = Nokogiri::HTML5.fragment(html)

  def invalid(path, message, &block)
    error = assert_raises(BauplanUI::Invalid, ActionView::Template::Error, &block)
    error = error.cause if error.is_a?(ActionView::Template::Error)
    assert_instance_of BauplanUI::Invalid, error
    assert_equal path, error.path
    assert_match message, error.message
  end

  def test_supported_bodies_name_a_default_slot_of_a_shipped_node
    assert_equal({"app_shell" => :main, "dock" => :main, "popover_panel" => :children, "sidebar" => :children, "page" => :main,
                  "card" => :children, "dialog" => :children, "sheet" => :children, "stack" => :children,
                  "cluster" => :children, "split" => :children, "grid" => :children}, BauplanUI::RAILS_BODIES)
    assert_predicate BauplanUI::RAILS_BODIES, :frozen?
    BauplanUI::RAILS_BODIES.each do |name, slot|
      type = BauplanUI.registry.fetch(name)[:required].fetch(slot)
      assert type == :children || type[:slot].include?(:layout), name
    end
  end

  def test_real_layout_wraps_the_page_in_the_shell
    Dir.mktmpdir do |dir|
      {"layouts/application" => <<~LAYOUT, "drawings/index" => <<~PAGE, "drawings/_row" => "<li><%= title %></li>\n"}.each do |name, source|
        <!doctype html>
        <body class="bpu"><%= yield :notice %>
        <%= bauplan_ui ui: :app_shell, brand: {title: "Sheet 7"}, label: "Project",
              groups: [{links: [{label: "Drawings", href: "/drawings", current: true}]}] do %>
          <%= yield %>
        <% end %>
        <footer>after</footer></body>
      LAYOUT
        <% content_for :notice, "Saved & filed" %>
        <%= bauplan_ui ui: :page_header, title: title %>
        <ul><%= render partial: "drawings/row", collection: ["A & B", "Stairs"], as: :title %></ul>
      PAGE
        file = File.join(dir, "#{name}.html.erb")
        FileUtils.mkdir_p(File.dirname(file))
        File.write(file, source)
      end
      view = extend_view(ActionView::Base.with_empty_template_cache.with_view_paths([dir]))
      html = view.render(template: "drawings/index", layout: "layouts/application", locals: {title: HOSTILE})
      doc = Nokogiri::HTML5(html)
      assert_equal 1, doc.css("main").size
      region = doc.at_css("main.bpu-sidebar-content > .bpu-page-body > .bpu-region")
      # Fragments are direct children, so they take the region's own spacing.
      assert_equal %w[div ul], region.element_children.map(&:name)
      assert_equal HOSTILE, region.at_css("h1").text
      assert_equal ["A & B", "Stairs"], region.css("li").map(&:text)
      assert_empty doc.css("script")
      assert_equal "after", doc.at_css("body > footer").text
      assert_match(/\A\s*Saved & filed\s*\z/, doc.at_css("body").children.first.text)
      assert_equal doc.at_css(".bpu-sidebar-skip")["href"], "##{doc.at_css("main")["id"]}"
    end
  end

  def test_block_renders_where_the_authored_slot_would
    text = {ui: :text, text: "Plan"}
    [[SHELL.merge(width: :form, aside: [{ui: :text, text: "Notes"}]), :main], [SIDEBAR.merge(mode: :embedded), :children]].each do |node, slot|
      expected = @view.bauplan_ui(node.merge(slot => [text]), scope: "shell")
      actual = @view.bauplan_ui(node, scope: "shell") { @view.bauplan_ui(text) }
      assert_equal expected, actual
      assert_predicate actual, :html_safe?
    end
  end

  def test_string_keys_and_positional_nodes_work
    node = JSON.parse(JSON.generate(SHELL))
    before = Marshal.load(Marshal.dump(node))
    assert_includes erb("<%= bauplan_ui(node) do %><p>Plan</p><% end %>", node: node), "<p>Plan</p>"
    assert_equal before, node
  end

  def test_capture_honors_the_current_safety_of_the_return_value
    body = " <em>Study & model</em> ".html_safe
    body.strip!
    refute_predicate body, :html_safe?
    doc = parse(@view.bauplan_ui(ui: :card) { body })
    assert_empty doc.css("em")
    assert_equal body.to_s, doc.at_css("section").text
  end

  def test_bad_arguments_in_blocks_keep_the_ordinary_diagnostic_path
    invalid("$.ui", "expected a component name, got Array") { @view.bauplan_ui(ui: [Drawing.new]) { "x" } }
    invalid("scope", "expected letters") do
      @view.bauplan_ui(ui: :stack) { @view.bauplan_ui(ui: :card, scope: "a b") { "x" } }
    end
  end

  def test_plain_output_is_escaped_by_rails
    [@view.bauplan_ui(SHELL) { HOSTILE },
     erb("<%= bauplan_ui(node) do %><%= text %><% end %>", node: SHELL, text: HOSTILE)].each do |html|
      doc = parse(html)
      assert_empty doc.css("script")
      assert_equal HOSTILE, doc.at_css("main .bpu-region").text
    end
  end

  if defined?(Phlex::Rails::SGML)
    class PhlexLayout < Phlex::HTML
      extend Phlex::Rails::HelperMacros
      register_output_helper :bauplan_ui

      def view_template
        p(id: "before") { "Before" }
        bauplan_ui(SHELL, scope: "shell") do
          bauplan_ui(SIDEBAR.merge(mode: :embedded), scope: "panel") do
            p(id: "drawing") { HOSTILE }
          end
        end
        p(id: "after") { "After" }
      end
    end

    def test_phlex_layout_with_nested_template_bodies
      doc = parse(PhlexLayout.new.render_in(@view))
      assert_equal ["before", nil, "after"], doc.element_children.map { |n| n["id"] }
      assert_equal 1, doc.css("main").length
      assert_equal 1, doc.css("#drawing").length
      assert_equal HOSTILE, doc.at_css('main .bpu-sidebar[data-bpu-mode="embedded"] #drawing').text
      assert_empty doc.css("script")
    end
  end

  def test_generated_ids_are_stable_and_distinct_from_the_body
    shell = ->(body) { parse(erb("<%= bauplan_ui(node, scope: 'shell') do %>#{body}<% end %>", node: SHELL)).at_css("main")["id"] }
    assert_equal shell.("<p>a</p>"), shell.("<%= bauplan_ui(ui: :input, label: 'A') %>" * 2)

    html = erb(<<~ERB, node: SIDEBAR.merge(mode: :embedded), shell: SHELL)
      <%= bauplan_ui(shell) do %>
        <%= bauplan_ui(node) do %><%= bauplan_ui(ui: :input, label: "First") %><% end %>
        <%= bauplan_ui(ui: :input, label: "Second") %>
      <% end %>
      <%= bauplan_ui(ui: :input, label: "Third") %>
    ERB
    ids = parse(html).css("[id]").map { |element| element["id"] }
    assert_equal ids.uniq, ids
    assert_equal 3, parse(html).css("input").size

    record = Drawing.new(id: 7)
    assert_match(/\Abpu-shell_rails_body_test_drawing_7-/, parse(@view.bauplan_ui(SHELL, scope: [:shell, record]) { "x" }).at_css("main")["id"])
  end

  def test_sibling_scoped_forms_keep_their_own_fields_and_errors
    first, second = Drawing.new(id: 1, title: "Plan <A>"), Drawing.new(id: 2, title: "")
    second.valid?
    html = erb(<<~ERB, shell: SHELL, first: first, second: second)
      <%= bauplan_ui(shell) do %>
        <%= bauplan_ui_form({ui: :stack, children: [{ui: :input, attribute: :title, hint: "On the sheet"}, {ui: :button, label: "Save", type: :submit}]},
              model: first, url: "/drawings/1", scope: first, form_scope: :drawing, namespace: :first) %>
        <%= form_with model: second, url: "/drawings/2", scope: :drawing, namespace: :second, builder: BauplanUI::FormBuilder do |f| %>
          <%= f.bauplan_ui({ui: :input, attribute: :title}, scope: second) %>
          <%= f.submit "Save" %>
        <% end %>
      <% end %>
    ERB
    doc = parse(html)
    forms = doc.css("main .bpu-region > form")
    assert_equal ["/drawings/1", "/drawings/2"], forms.map { |form| form["action"] }
    assert_equal 2, doc.css("form").size
    assert_equal ["Plan <A>", ""], forms.map { |form| form.at_css('input[name="drawing[title]"]')["value"].to_s }
    assert_equal %w[first_drawing_title second_drawing_title], forms.map { |form| form.at_css('input[name="drawing[title]"]')["id"] }
    assert_equal [nil, "true"], forms.map { |form| form.at_css('input[name="drawing[title]"]')["aria-invalid"] }
    ids = doc.css("[id]").map { |element| element["id"] }
    assert_equal ids.uniq, ids
  end

  def test_rejections_happen_before_the_block_runs
    ran = false
    body = proc { ran = true; "x" }
    invalid("$", "button takes no block; only app_shell, dock, popover_panel, sidebar, page, card, dialog, sheet, stack, cluster, split and grid do") { @view.bauplan_ui(ui: :button, label: "Save", &body) }
    invalid("$.ui", "Try app_shell") { @view.bauplan_ui(ui: :app_shel, &body) }
    invalid("$", "expected object with ui") { @view.bauplan_ui("app_shell", &body) }
    invalid("$", "keys must be names") { @view.bauplan_ui({1 => 2}, &body) }
    invalid("$.main", "not both") { @view.bauplan_ui(SHELL.merge(main: [{ui: :text, text: "x"}]), &body) }
    invalid("$.main", "not both") { @view.bauplan_ui(SHELL.merge("main" => nil), &body) }
    invalid("$.children", "not both") { @view.bauplan_ui(SIDEBAR.merge(children: []), &body) }
    # Every other prop keeps its ordinary validation.
    invalid("$.label", "required for app_shell") { @view.bauplan_ui(SHELL.except(:label), &body) }
    invalid("$.widht", "Try width") { @view.bauplan_ui(SHELL.merge(widht: :form), &body) }
    invalid("scope", "expected letters") { @view.bauplan_ui(SHELL, scope: "a b", &body) }
    refute ran
    invalid("$.main", "required for app_shell") { @view.bauplan_ui(SHELL) }
  end

  def test_positional_nodes_cannot_silently_discard_keyword_props
    invalid("$", "pass a positional node or component keyword props, not both") do
      erb(<<~ERB, shell: SHELL)
        <%= bauplan_ui(shell, main: [{ui: :text, text: "One"}]) do %>
          <p>Two</p>
        <% end %>
      ERB
    end
    invalid("$", "not both") { @view.bauplan_ui(SHELL.merge(main: [{ui: :text, text: "One"}]), widht: :form) }
  end

  def test_navigation_renderer_rejections_before_the_body_slot_do_not_capture_it
    [SHELL, SIDEBAR].each do |node|
      ran = false
      node = node.merge(groups: [{links: [{label: "One", primary: true, href: "/"}]}])
      path = node[:ui] == :app_shell ? "$>app_shell.groups[0].links[0].primary" : "$.groups[0].links[0].primary"
      invalid(path, "requires icon") { @view.bauplan_ui(node) { ran = true; "x" } }
      refute ran
    end
  end

  def test_empty_blocks_are_rejected
    ["", " \n ", "<% nil %>", "<%= yield %>"].each do |source|
      invalid("$.main", "rendered no content") { erb("<%= bauplan_ui(node) do %>#{source}<% end %>", node: SHELL) }
    end
    invalid("$.children", "rendered no content") { @view.bauplan_ui(SIDEBAR) { {ui: :text, text: "a node, not output"} } }
  end

  def test_form_helpers_reject_blocks_instead_of_dropping_them
    ran = false
    body = proc { ran = true; "x" }
    tree = {ui: :stack, children: [{ui: :input, attribute: :title}]}
    invalid("$", "bauplan_ui_form takes no block") { @view.bauplan_ui_form(tree, model: Drawing.new, url: "/drawings", &body) }
    @view.form_with(model: Drawing.new, url: "/drawings", builder: BauplanUI::FormBuilder) do |f|
      invalid("$", "take no block") { f.bauplan_ui(SHELL, &body) }
      invalid("$", "take no block") { f.bauplan_ui(tree, &body) }
      invalid("$", "take no block") { f.input(:title, &body) }
      invalid("$", "takes no block") { f.submit("Save", &body) }
      invalid("$", "take no block") { f.error_summary(&body) }
      %i[textarea checkbox].each do |name|
        invalid("$", "takes no block") { f.public_send(name, :title, &body) }
        invalid("$", "takes no block") { f.public_send(name, :title, class: "native", &body) }
        invalid("$", "takes no block") { f.public_send(name, :title, {class: "native"}, &body) }
      end
      invalid("$", "takes no block") { f.submit("Save", class: "native", &body) }
      invalid("$", "takes no block") { f.submit({class: "native"}, &body) }
    end
    refute ran
  end

  def test_native_select_rejects_bauplan_ui_props_instead_of_dropping_them
    ran = false
    body = proc { ran = true; "x" }
    @view.form_with(model: Drawing.new, url: "/drawings", builder: BauplanUI::FormBuilder) do |f|
      invalid("$.options", "cannot combine BauplanUI select props with Rails choices or a block") do
        f.select(:title, options: ["First"], label: "Title", &body)
      end
      invalid("$.label", "cannot combine") { f.select(:title, label: "Title", &body) }
      invalid("$.options", "cannot combine") { f.select(:title, ["First"], options: ["Second"]) }
      invalid("$", "not both") { f.bauplan_ui({ui: :input, attribute: :title}, hint: "Would be ignored") }
    end
    refute ran
  end

  def test_ordinary_rails_blocks_still_work_in_forms
    html = erb(<<~ERB, record: Drawing.new(title: "Plan"))
      <%= form_with model: record, url: "/drawings", builder: BauplanUI::FormBuilder do |f| %>
        <%= f.label(:title) { "Name" } %>
        <%= f.select(:title, nil, {include_blank: "Choose"}, class: "native") do %><option>Plan</option><% end %>
        <%= f.button(type: :submit) do %><b>Save</b><% end %>
        <%= f.collection_checkboxes(:title, [["Plan", "Plan"]], :first, :last) { |b| b.label { b.checkbox } } %>
        <%= f.textarea :title, class: "native" %>
      <% end %>
    ERB
    doc = parse(html)
    assert_equal %w[Name Save], [doc.at_css("label").text, doc.at_css("button b").text]
    assert_equal %w[Choose Plan], doc.css("select.native option").map(&:text)
    assert doc.at_css('label > input[type="checkbox"]')
    assert doc.at_css("textarea.native")
  end

  def test_body_markup_never_reaches_recipes_or_json
    seen = nil
    recipe = BauplanUI.recipes.fetch("app_shell")
    BauplanUI.recipes["app_shell"] = ->(n) { recipe.call(seen = n) }
    names = BauplanUI.registry.keys
    @view.bauplan_ui(SHELL) { "secret-7f3a" }
    refute_includes seen.inspect, "secret-7f3a"
    assert_raises(BauplanUI::Invalid) { JSON.generate(seen) }
    # A copied placeholder cannot be exchanged for markup in another render.
    refute_includes BauplanUI.render(ui: :stack, children: seen[:main]), "secret-7f3a"
    assert_equal names, BauplanUI.registry.keys
    refute_includes BauplanUI.contract("stack").to_json, "secret-7f3a"
  ensure
    BauplanUI.recipes["app_shell"] = recipe
  end

  def test_errors_in_the_block_leave_the_host_buffer_intact
    @view.concat("before")
    assert_raises(KeyError) { @view.bauplan_ui(SHELL) { @view.concat("lost"); raise KeyError } }
    assert_equal "before", @view.output_buffer.to_s
    assert_includes @view.bauplan_ui(SHELL) { "ok" }, "ok"
  end
end
