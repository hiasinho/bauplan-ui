# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require "action_view"
require "action_view/helpers"
# Run in a second process: the optional adapter patches Phlex globally.
require "phlex-rails" if ENV["BAUPLAN_UI_PHLEX_RAILS"] == "1"
require_relative "../lib/bauplan_ui"

class PhlexIntegrationTest < Minitest::Test
  HOSTILE = %q{"><script>alert(1)</script>&amp;}
  PHLEX_RAILS = defined?(Phlex::Rails::SGML)

  class Badge < Phlex::HTML
    def initialize(label) = @label = label
    def view_template
      span(class: "app-badge", title: @label) { @label }
    end
  end

  # An application base class with the standard Rails renderable protocol.
  class HostComponent < Phlex::HTML
    def render_in(view, &) = view.capture { call(context: {host: view}, &).html_safe }
    def host = context.fetch(:host)
  end

  class PlanLink < HostComponent
    def initialize(label, url) = (@label, @url = label, url)
    def view_template
      article do
        raw safe(host.link_to(@label, @url, class: "app-link"))
        raw safe(host.form_with(url: @url, method: :patch) { |f| f.text_field(:title, value: @label) })
        small { host.number_to_currency(12.5) }
        em { host.current_name }
      end
    end
  end

  class ContextProbe < Phlex::HTML
    def view_template
      seen = context[:mark]
      context[:mark] = "leaked"
      # phlex-rails supplies its own accessor for the same host view.
      view = PHLEX_RAILS ? view_context : context[:rails_view]
      i { "#{seen || 'clean'} #{view&.current_name || 'offline'}" }
    end
  end

  class Hidden < Phlex::HTML
    def render? = false
    def view_template = plain("never")
  end

  class Panel < Phlex::HTML
    def view_template(&) = section(&)
  end

  class Returning < Phlex::HTML
    def initialize(value) = @value = value
    def render_in(_view) = @value
  end

  def setup = @added = []

  def teardown
    @added.each do |name|
      BauplanUI.registry.delete(name)
      BauplanUI::View.remove_method(:"draw_#{name}")
    end
  end

  def leaf(name = :phlex_probe, &renderer)
    @added << name.to_s
    BauplanUI.register(name, kind: :content, &renderer)
    {ui: name}
  end

  def host(name = "Ada & Co")
    ActionView::Base.with_empty_template_cache.empty.extend(BauplanUI::Helper).tap do |view|
      view.define_singleton_method(:protect_against_forgery?) { false }
      view.define_singleton_method(:current_name) { name }
    end
  end

  def parse(html) = Nokogiri::HTML5.fragment(html)

  def error_for(component = nil, view: nil, &make)
    node = leaf { |_| render_phlex(make ? make.call : component) }
    assert_raises(ArgumentError) { view ? view.bauplan_ui(node) : BauplanUI.render(node) }
  ensure
    teardown
    @added.clear
  end

  def test_plain_component_renders_in_place_in_both_hosts
    node = leaf { |_| div { plain "a"; render_phlex(Badge.new("B2")); plain "z" } }
    expected = '<div>a<span class="app-badge" title="B2">B2</span>z</div>'
    assert_equal expected, BauplanUI.render(node)
    html = host.bauplan_ui(node)
    assert_equal expected, html
    assert_predicate html, :html_safe?
  end

  def test_component_text_and_attributes_stay_escaped
    node = leaf { |_| render_phlex(Badge.new(HOSTILE)) }
    [BauplanUI.render(node), host.bauplan_ui(node)].each do |html|
      doc = parse(html)
      assert_empty doc.css("script")
      assert_equal HOSTILE, doc.at_css(".app-badge").text
    end
  end

  def test_render_in_uses_real_rails_helpers
    node = leaf { |_| render_phlex(PlanLink.new(HOSTILE, "/plans/7")) }
    doc = parse(host.bauplan_ui(node))
    assert_empty doc.css("script")
    assert_equal ["/plans/7", HOSTILE], [doc.at_css("article > a.app-link")["href"], doc.at_css("a").text]
    assert_equal "patch", doc.at_css('article > form input[name="_method"]')["value"]
    assert_equal HOSTILE, doc.at_css('form input[name="title"]')["value"]
    assert_equal ["$12.50", "Ada & Co"], [doc.at_css("small").text, doc.at_css("em").text]
  end

  def test_rails_template_keeps_page_order
    node = leaf { |_| render_phlex(PlanLink.new("Plan", "/plans/7")) }
    html = host.render(inline: "<p>before</p><%= bauplan_ui(node) %><p>after</p>", locals: {node: node})
    assert_equal %w[p article p], parse(html).element_children.map(&:name)
  end

  def test_both_form_paths_pass_the_host_view
    node = leaf { |_| render_phlex(ContextProbe.new) }
    view = host
    tree = {ui: :stack, children: [node]}
    [view.bauplan_ui_form(tree, url: "/plans"),
     view.form_with(url: "/plans", builder: BauplanUI::FormBuilder) { |f| f.bauplan_ui(node) }].each do |html|
      assert_equal "clean Ada & Co", parse(html).at_css("i").text
    end
  end

  def test_context_does_not_leak_between_components_views_or_threads
    node = leaf { |_| 2.times { render_phlex(ContextProbe.new) }; plain context.key?(:mark).to_s }
    expected = ->(who) { "<i>clean #{who}</i>" * 2 + "false" }
    assert_equal expected.("offline"), BauplanUI.render(node)
    results = 8.times.map { |i| Thread.new { host("user #{i}").bauplan_ui(node) } }.map(&:value)
    assert_equal 8.times.map { |i| expected.("user #{i}") }, results
    assert_equal expected.("offline"), BauplanUI.render(node)
  end

  def test_nothing_is_emitted_for_a_component_that_declines_to_render
    node = leaf { |_| render_phlex(Hidden.new) }
    assert_equal "", BauplanUI.render(node)
    assert_equal "", host.bauplan_ui(node)
  end

  def test_content_block_uses_the_component_argument
    node = leaf { |_| render_phlex(Panel.new { |c| c.strong { HOSTILE } }) }
    [BauplanUI.render(node), host.bauplan_ui(node)].each do |html|
      assert_equal HOSTILE, parse(html).at_css("section > strong").text
    end
    node = leaf(:phlex_stray) { |_| render_phlex(Panel.new { strong { "misplaced" } }) }
    [nil, host].each do |view|
      error = assert_raises(ArgumentError) { view ? view.bauplan_ui(node) : BauplanUI.render(node) }
      assert_match "written to the surrounding view", error.message
    end
    node = leaf(:phlex_block) { |_| render_phlex(Panel.new) { "lost" } }
    assert_match "takes no block", assert_raises(ArgumentError) { BauplanUI.render(node) }.message
  end

  def test_rejects_everything_but_a_component_without_showing_the_value
    renderable = Struct.new(:secret) { def render_in(_view) = "<b>no</b>".html_safe }
    values = ["token-7f3a", "token-7f3a".html_safe, :"token-7f3a", nil, ["token-7f3a"], {inline: "token-7f3a"},
              -> { "token-7f3a" }, renderable.new("token-7f3a"), Phlex::SVG.new, BasicObject.new]
    [nil, host].each do |view|
      values.each do |value|
        error = error_for(value, view: view)
        assert_match "expects a Phlex::HTML instance", error.message
        refute_includes error.message, "token-7f3a"
      end
    end
    assert_match "pass an instance", error_for(Badge).message
    assert_match "BauplanUI view", error_for { BauplanUI::View.new({ui: "text", text: "x"}) }.message
  end

  def test_render_in_must_return_safe_markup
    # phlex-rails marks all SafeBuffers as SafeObjects, even after mutation.
    changed = "<b>raw</b>".html_safe
    changed.upcase!
    refute_predicate changed, :html_safe?
    ["<b>raw</b>", changed, nil, 3].each do |value|
      assert_match "must return an html_safe String", error_for(view: host) { Returning.new(value) }.message
    end
    node = leaf { |_| render_phlex(Returning.new("<b>ok</b>".html_safe)) }
    assert_equal "<b>ok</b>", host.bauplan_ui(node)
  end

  def test_side_effects_in_the_host_buffer_cannot_escape_the_component
    noisy = Class.new(Phlex::HTML) do
      def initialize(fail:) = @fail = fail
      def render_in(view)
        view.concat("stray")
        raise KeyError if @fail
        "<b>component</b>".html_safe
      end
    end
    view = host
    view.concat("before")
    [true, false].each do |fail|
      node = leaf(:"noisy_#{fail}") { |_| render_phlex(noisy.new(fail: fail)) }
      assert_raises(fail ? KeyError : ArgumentError) { view.bauplan_ui(node) }
      assert_equal "before", view.output_buffer.to_s
    end
  end

  def test_component_instances_are_single_use
    shared = Badge.new("once")
    node = leaf { |_| render_phlex(shared) }
    BauplanUI.render(node)
    assert_raises(Phlex::DoubleRenderError) { BauplanUI.render(node) }
  end

  def test_component_errors_propagate_and_the_view_recovers
    broken = Class.new(HostComponent) { def view_template = div { raise KeyError, "boom" } }
    fail_once = true
    node = leaf { |_| render_phlex(fail_once ? broken.new : Badge.new("ok")) }
    view = host
    assert_equal "boom", assert_raises(KeyError) { view.bauplan_ui(node) }.message
    fail_once = false
    assert_equal "ok", parse(view.bauplan_ui(node)).text
  end

  if PHLEX_RAILS
    class NativeCard < Phlex::HTML
      include Phlex::Rails::Helpers::LinkTo
      include Phlex::Rails::Helpers::FormWith

      def view_template
        aside do
          link_to("/plans/7") { strong { HOSTILE } }
          form_with(url: "/plans/7") { |f| f.text_field :title }
          render Badge.new("nested")
          em { view_context.current_name }
        end
      end
    end

    def test_phlex_rails_adapters_use_the_host_view
      node = leaf { |_| div { plain "a"; render_phlex(NativeCard.new); plain "z" } }
      2.times do |i|
        doc = parse(host("user #{i}").render(inline: "<p>before</p><%= bauplan_ui(node) %>", locals: {node: node}))
        assert_equal %w[p div], doc.element_children.map(&:name)
        assert_equal %w[text aside text], doc.at_css("div").children.map(&:name)
        assert_equal HOSTILE, doc.at_css('aside > a[href="/plans/7"] > strong').text
        assert_equal ["nested", "user #{i}"], [doc.at_css("aside > .app-badge").text, doc.at_css("em").text]
        assert doc.at_css('aside > form input[name="title"]')
      end
    end
  end
end
