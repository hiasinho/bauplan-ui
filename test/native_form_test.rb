# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require "action_view"
require "action_view/helpers"
require_relative "../lib/bauplan_ui"

class NativeFormTest < Minitest::Test
  def setup
    @view = ActionView::Base.with_empty_template_cache.empty.extend(BauplanUI::Helper)
    def @view.protect_against_forgery? = true
    def @view.request_forgery_protection_token = :custom_csrf
    def @view.form_authenticity_token(form_options:) = form_options.empty? ? "multiple" : form_options.values_at(:method, :action).join(" ")
    @button = {ui: :button, label: "Save", type: :submit}
    @form = {ui: :form, url: "/plans/7?a=1&b=2", method: :patch, children: [@button]}
  end

  def both(tree)
    json = JSON.parse(tree.to_json)
    [BauplanUI.render(json, scope: "plans"), @view.bauplan_ui(json, scope: "plans")].map do |html|
      Nokogiri::HTML5.fragment(html)
    end
  end

  def test_native_methods_and_rails_tokens
    %w[get post put patch delete].each do |method|
      standalone, rails = both(@form.merge(method: method))
      [standalone, rails].each do |doc|
        form = doc.at_css("form")
        assert_equal @form[:url], form["action"]
        assert_equal method == "get" ? "get" : "post", form["method"]
        assert_nil form["data-remote"]
        assert_nil form["enctype"]
        overrides = form.css('input[type=hidden][name="_method"]').map { |i| i["value"] }
        assert_equal %w[get post].include?(method) ? [] : [method], overrides
      end
      assert_empty standalone.css('input[name="custom_csrf"], input[name="authenticity_token"]')
      tokens = rails.css('input[type=hidden][name="custom_csrf"]').map { |i| i["value"] }
      assert_equal method == "get" ? [] : ["#{method} #{@form[:url]}"], tokens
    end
  end

  def test_resolved_fields_and_form_attributes_remain_text
    value = %q{"><b>&amp;</b>}
    field = {ui: :input, name: "plan[title]", label: value, value: value}
    tree = @form.merge(id: "editor", data: {"preserve-draft" => "true", note: value}, aria: {labelledby: "title"},
      children: [{ui: :text, id: "title", text: "Plan"}, field, @button])
    both(tree).each do |doc|
      form = doc.at_css('form#editor[data-preserve-draft=true][aria-labelledby=title]')
      assert_equal value, form["data-note"]
      assert_equal value, form.at_css("label").text
      assert_equal value, form.at_css('input[name="plan[title]"]')["value"]
      assert_empty form.css("b")
    end
    assert_empty BauplanUI.lint(tree, document: true)
  end

  def test_multipart_and_generated_ids_are_local_to_their_owners
    field = {ui: :input, label: "Name", name: "name"}
    upload = {ui: :file_upload, label: "Drawing", name: "drawing"}
    tree = {ui: :stack, children: [
      field, @form.merge(children: [{ui: :card, children: [field, upload]}]),
      @form.merge(children: [field]), @form.merge(children: [field.merge(type: :file)]),
      field.merge(id: "bpu-plans-2")
    ]}
    both(tree).each do |doc|
      assert_equal ["multipart/form-data", nil, "multipart/form-data"], doc.css("form").map { |f| f["enctype"] }
      assert_equal %w[bpu-plans-1 bpu-plans-3 bpu-plans-5 bpu-plans-6 bpu-plans-2],
        doc.css('input[name="name"]').map { |i| i["id"] }
      assert_equal 2, doc.css('input[type="file"]').size
    end
  end

  def test_external_file_uploads_enable_multipart_on_the_actual_owner
    field = {ui: :input, type: :file, name: "drawing", label: "Drawing", form: "upload"}
    owner = @form.merge(id: "upload")
    [[field, owner], [owner, field], [owner.merge(multipart: true)]].each do |parts|
      both(ui: :stack, children: [@form, *parts]).each do |doc|
        assert_equal [nil, "multipart/form-data"], doc.css("form").map { |f| f["enctype"] }
      end
    end
  end

  def test_local_paths_explicit_method_and_resolved_children_are_required
    ["//remote.test", "/\\remote.test", "https://remote.test", "mailto:a@b", "?q=a", "#here", "plans"].each do |url|
      error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(@form.merge(url: url)) }
      assert_equal "$.url", error.path
    end
    [@form.except(:method), @form.merge(method: :trace), @form.except(:children),
     @form.merge(children: [{ui: :input, attribute: :title}])].each do |tree|
      assert_raises(BauplanUI::Invalid) { @view.bauplan_ui(tree) }
    end
  end

  def test_nested_forms_fail_at_the_expanded_node_in_all_renderers
    form = @form
    BauplanUI.compose(:plan_form_test, kind: :group) { |_| form }
    stack = {ui: :stack, children: [{ui: :plan_form_test}]}
    tree = @form.merge(children: [stack])
    path = "$.children[0].children[0]>plan_form_test"
    assert_equal [path], BauplanUI.diagnose(tree).map { |i| i[:path] }
    assert_equal path, assert_raises(BauplanUI::Invalid) { @view.bauplan_ui(tree) }.path
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(@form.merge(children: [@form])) }
    assert_raises(BauplanUI::Invalid) { @view.bauplan_ui_form(stack, url: "/plans") }
    assert_raises(BauplanUI::Invalid) do
      @view.form_with(url: "/plans", builder: BauplanUI::FormBuilder) { |builder| builder.bauplan_ui(stack) }
    end
  ensure
    BauplanUI.registry.delete("plan_form_test")
    BauplanUI.recipes.delete("plan_form_test")
  end

  def test_rails_signs_only_multi_destination_forms_for_alternate_actions
    preview = @button.merge(formaction: "/preview")
    doc = Nokogiri::HTML5.fragment(@view.bauplan_ui(ui: :stack, children: [
      @form, @form.merge(children: [preview]), preview.merge(form: "external"), @form.merge(id: "external")
    ]))
    assert_equal ["patch #{@form[:url]}", "multiple", "multiple"], doc.css('[name=custom_csrf]').map { |token| token["value"] }
  end

  def test_rails_specific_submit_options_keep_native_dispatch
    html = @view.form_with(url: "/plans", builder: BauplanUI::FormBuilder) do |builder|
      builder.submit("Preview", formnovalidate: true, formmethod: :get, name: nil)
    end
    assert Nokogiri::HTML5.fragment(html).at_css('input[type=submit][formnovalidate][formmethod=get]:not([name])')
  end

  def test_formnovalidate_is_submit_only_and_keeps_the_builder_button
    submit = @button.merge(formnovalidate: true, formaction: "/plans/draft")
    tree = {ui: :stack, children: [@form.merge(id: "editor", children: []),
      @button.merge(form: "editor", formnovalidate: false), submit.merge(form: "editor")]}
    both(tree).each do |doc|
      assert doc.at_css('button[type=submit][form=editor][formnovalidate][formaction="/plans/draft"]')
      assert_equal 1, doc.css("[formnovalidate]").size
    end
    assert_empty BauplanUI.lint(tree, document: true)
    html = @view.form_with(url: "/plans", builder: BauplanUI::FormBuilder) do |builder|
      builder.submit("Draft", formnovalidate: true, data: {turbo_submits_with: "Saving"})
    end
    assert Nokogiri::HTML5.fragment(html).at_css("button.bpu-btn[type=submit][formnovalidate][data-turbo-submits-with=Saving]")
    [{}, {type: :button}, {type: :reset}, {href: "/plans"}, {action: "plan#save"}].each do |props|
      invalid = {ui: :button, label: "Draft", formnovalidate: true}.merge(props)
      assert_equal "$.formnovalidate", assert_raises(BauplanUI::Invalid) { BauplanUI.validate(invalid) }.path
    end
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(@button.merge(formnovalidate: "true")) }
  end
end
