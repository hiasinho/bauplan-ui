# frozen_string_literal: true
require "minitest/autorun"
require "active_model"
require "action_view"
require "action_view/helpers"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class AutofocusTest < Minitest::Test
  class Release
    include ActiveModel::Model
    attr_accessor :id, :notes, :version, :tracks
    validates :version, :notes, presence: true
    def persisted? = !!id
    def tracks_attributes=(items)
      self.tracks = items.map { |item| Release.new(item) }
    end
  end

  def setup
    @view = ActionView::Base.with_empty_template_cache.empty
    @view.extend(BauplanUI::Helper)
    @record = Release.new(version: 12, tracks: [Release.new(id: 7, version: 2)])
    @record.valid?
  end

  def builder
    BauplanUI::FormBuilder.new(:release, @record, @view, namespace: :main)
  end

  def tree(node)
    Nokogiri::HTML5.fragment(@view.bauplan_ui_form(node, model: @record, form_scope: :release, url: "/releases", namespace: :main))
  end

  def invalid(path, &block)
    assert_equal path, assert_raises(BauplanUI::Invalid, &block).path
  end

  def test_autofocus_is_a_boolean_on_the_native_control_only
    {input: "input", textarea: "textarea", native_select: "select"}.each do |ui, tag|
      props = {ui: ui, label: "Title"}
      props[:options] = [{value: "live", label: "Live"}] if ui == :native_select
      doc = Nokogiri::HTML5.fragment(BauplanUI.render(**props, autofocus: true))
      assert_equal [tag], doc.css("[autofocus]").map(&:name)
      refute_includes BauplanUI.render(**props, autofocus: false), "autofocus"
      invalid("$.autofocus") { BauplanUI.render(**props, autofocus: "false") }
    end
    invalid("$.autofocus") { BauplanUI.render(ui: :input_group, label: "Title", prefix: "#", autofocus: true) }
  end

  def test_builder_keeps_bauplan_ui_label_and_model_errors_with_autofocus
    f = builder
    doc = Nokogiri::HTML5.fragment(f.textarea(:notes, autofocus: true, label: "Credits", hint: "Include performers"))
    assert doc.at_css("textarea.bpu-textarea#main_release_notes[required][autofocus][aria-invalid=true]")
    assert_equal "Credits*", doc.at_css('label[for="main_release_notes"]').text
    assert_equal %w[main_release_notes-hint main_release_notes-error], doc.at_css("textarea")["aria-describedby"].split
    assert_equal "Can't be blank", doc.at_css("#main_release_notes-error").text
    assert_includes f.bauplan_ui(ui: :textarea, attribute: :notes, autofocus: false), "bpu-textarea"
    invalid("$.autofocus") { f.textarea(:notes, autofocus: 1, label: "Notes") }
    [{}, {spellcheck: false}, {rows: 1}, {placeholder: true}, {data: {foo_bar: 1}}, {autofocus: "autofocus"}].each do |opts|
      native = Nokogiri::HTML5.fragment(f.textarea(:notes, **{autofocus: true}.merge(opts)))
      assert native.at_css("textarea[autofocus]")
      refute native.at_css("label"), opts.inspect
    end
    assert Nokogiri::HTML5.fragment(f.textarea(:notes, class: "native", autofocus: true)).at_css("textarea.native[autofocus]")
    assert Nokogiri::HTML5.fragment(f.input(:notes, autofocus: true)).at_css(".bpu-input input[autofocus]")
    assert Nokogiri::HTML5.fragment(f.select(:version, options: [12], autofocus: true)).at_css(".bpu-input select[autofocus]")
  end

  def test_hidden_errors_have_no_unfocusable_links
    @record.errors.add(:version, "is stale")
    doc = tree(ui: :stack, children: [{ui: :error_summary}, {ui: :hidden_field, attribute: :version},
      {ui: :input, attribute: :notes}])
    assert_includes doc.at_css(".bpu-error-summary").text, "Version is stale"
    assert_equal ["#main_release_notes"], doc.css(".bpu-error-summary a").map { |a| a["href"] }
  end

  def test_explicit_hidden_value_is_escaped_and_has_no_visible_frame
    node = {ui: :hidden_field, name: "release[source]", value: %q{"><b>&</b>}, data: {source: "page"}}
    doc = Nokogiri::HTML5.fragment(BauplanUI.render(node))
    assert_equal ["input"], doc.css("*").map(&:name)
    assert_equal node[:value], doc.at_css('input[type=hidden][name="release[source]"][data-source=page]')["value"]
    assert_equal "", Nokogiri::HTML5.fragment(BauplanUI.render(node.merge(value: ""))).at_css("input")["value"]
    invalid("$.name") { BauplanUI.render(node.except(:name)) }
    invalid("$.name") { BauplanUI.render(node.merge(name: " ")) }
    invalid("$.value") { BauplanUI.render(node.except(:value)) }
    invalid("$.value") { BauplanUI.render(node.merge(value: 2)) }
    invalid("$.autofocus") { BauplanUI.render(node.merge(autofocus: true)) }
    invalid("$") { BauplanUI.render(ui: :hidden_field, attribute: :version) }
  end

  def test_bound_hidden_values_and_overrides
    node = {"ui" => "hidden_field", "attribute" => "version"}
    {0 => "0", true => "true", false => "false", nil => "", :draft => "draft", "<&>" => "<&>"}.each do |value, expected|
      @record.version = value
      doc = tree(node)
      input = doc.at_css('input#main_release_version[type=hidden][name="release[version]"]')
      assert_equal expected, input["value"]
      assert_empty doc.css("label, .bpu-field, [aria-invalid], [required]")
    end
    @record.define_singleton_method(:version_before_type_cast) { "003" }
    assert_equal "003", tree(node).at_css("#main_release_version")["value"]
    doc = tree(node.merge("id" => "override", "value" => false, "disabled" => true))
    assert_equal "false", doc.at_css("#override[disabled]")["value"]
    assert_equal "", tree(node.merge("value" => "")).at_css("#main_release_version")["value"]
    assert_empty tree({ui: :hidden_field, attribute: :notes}).css("label, [aria-invalid], [required], [data-error]")
    invalid("$.name") { tree(node.merge("name" => "other")) }
    invalid("$.value") { tree(node.merge("value" => ["a"])) }
    invalid("$.label") { tree(node.merge("label" => "Version")) }
    invalid("$.attribute") { tree(node.merge("attribute" => "destroy")) }
  end

  def test_native_rails_helper_and_nested_id_capture
    f = builder
    assert_equal ActionView::Helpers::FormBuilder, f.method(:hidden_field).owner
    assert Nokogiri::HTML5.fragment(f.hidden_field(:version, {class: "native"})).at_css("input.native[type=hidden]")
    assert Nokogiri::HTML5.fragment(f.bauplan_ui(ui: :hidden_field, attribute: :version)).at_css("#main_release_version")
    version = {ui: :hidden_field, attribute: :version}
    [[version], [{ui: :hidden_field, attribute: :id}, version]].each do |children|
      doc = tree({ui: :fields_for, association: :tracks, children: children})
      assert_equal ["7"], doc.css('input[name="release[tracks_attributes][0][id]"]').map { |i| i["value"] }
      assert_equal "2", doc.at_css('input[name="release[tracks_attributes][0][version]"]')["value"]
    end
  end

  def test_submit_keeps_alternate_url_and_turbo_options_on_the_bauplan_ui_button
    f = builder
    doc = Nokogiri::HTML5.fragment(f.submit("Preview", formaction: "/releases/preview", data: {turbo_submits_with: "Preparing"}))
    assert doc.at_css('button.bpu-btn[type=submit][name=commit][value=Preview][formaction="/releases/preview"][data-turbo-submits-with=Preparing]')
    invalid("$.formaction") { f.submit("Preview", formaction: "https://example.org/preview") }
  end
end
