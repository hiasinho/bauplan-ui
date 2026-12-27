# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require "action_controller"
require "action_controller/test_case"
require_relative "../lib/bauplan_ui"

class DecisionDialogTest < Minitest::Test
  class DecisionsController < ActionController::Base
    helper BauplanUI::Helper
    self.allow_forgery_protection = true
    self.per_form_csrf_tokens = true
    protect_from_forgery with: :exception

    def show
      render_dialog
    end

    def record_decision
      note = params.expect(decision: [:note])[:note]
      if note.blank?
        render_dialog(error: "Enter the changes needed.")
      else
        render plain: note
      end
    end

    private

    def render_dialog(error: nil)
      tree = BauplanUI.example(:decision_dialog)
      if error
        tree["open"] = true
        tree["fields"].first["error"] = error
      end
      render html: view_context.bauplan_ui(tree, scope: "drawing_42"), status: error ? 422 : 200
    end
  end

  def setup
    load File.expand_path("../examples/decision_dialog.rb", __dir__)
    @example = BauplanUI.example(:decision_dialog)
  end

  def teardown
    BauplanUI.registry.delete("decision_dialog")
    BauplanUI.recipes.delete("decision_dialog")
  end

  def test_two_instances_keep_commands_ids_and_forms_separate
    approve = @example.merge("title" => "Approve drawing", "trigger_label" => "Review approval",
      "submit_label" => "Approve", "cancel_label" => "Back", "method" => "patch", "url" => "/drawings/43",
      "id" => "drawing_43_approval")
    tree = {ui: :stack, children: [@example, approve]}
    assert_empty BauplanUI.lint(tree, document: true)
    doc = Nokogiri::HTML5.fragment(BauplanUI.render(tree, scope: "decisions"))
    ids = doc.css("[id]").map { |el| el["id"] }
    assert_equal ids.uniq, ids
    assert_equal 2, doc.css("form").size
    assert_empty doc.css("form form, form button[command=show-modal]")

    [@example, approve].zip(doc.css("dialog")).each do |node, dialog|
      trigger = dialog.parent.at_css('button[type="button"][command="show-modal"]')
      assert_equal dialog["id"], trigger["commandfor"]
      assert_equal node["trigger_label"], trigger.text
      assert_equal node["title"], dialog.at_css("##{dialog['aria-labelledby']}").text
      assert_equal dialog["id"], dialog.at_css('button[command="close"]')["commandfor"]
      form = dialog.at_css('form[method="post"]')
      assert_equal node["url"], form["action"]
      assert_equal Array(node["method"]), form.css('[name="_method"]').map { |el| el["value"] }
      assert_equal node.fetch("cancel_label", "Cancel"), form.at_css('button[type="button"][data-bpu-close]').text
      assert_equal node["submit_label"], form.at_css('button[type="submit"]').text
      assert_equal form.at_css('textarea[name="decision[note]"][required]')["id"], form.at_css("label")["for"]
    end
    assert doc.at_css("#drawing_43_approval > dialog")
    assert_empty doc.css('[name="authenticity_token"]')
  end

  def test_validation_rejects_bad_props_slots_and_nested_forms
    {
      "$.fields" => [@example.except("fields"), @example.merge("fields" => [])],
      "$.fields[0]" => [@example.merge("fields" => [{ui: :button, label: "Not a field"}])],
      "$.method" => [@example.merge("method" => "get")],
      "$>decision_dialog.children[0].url" => [@example.merge("url" => "https://example.test/decisions")]
    }.each do |path, trees|
      trees.each do |tree|
        assert_equal path, assert_raises(BauplanUI::Invalid) { BauplanUI.validate(tree) }.path
      end
    end
    outer = {ui: :form, url: "/drawings", method: :post, children: [@example]}
    error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(outer) }
    assert_match(/forms cannot be nested/, error.message)
  end

  def test_rails_signs_and_accepts_the_submission_and_can_redisplay_errors
    session = ActionController::TestSession.new
    status, html = dispatch(:show, session, "/drawings/42")
    assert_equal 200, status
    doc = Nokogiri::HTML5.fragment(html)
    form = doc.at_css('form[method="post"]')
    assert_equal @example["url"], form["action"]
    token = form.at_css('input[type="hidden"][name="authenticity_token"]')["value"]
    refute_empty token

    status, html = dispatch(:record_decision, session, form["action"],
      {"authenticity_token" => token, "decision[note]" => ""})
    assert_equal 422, status
    dialog = Nokogiri::HTML5.fragment(html).at_css("dialog[open]")
    assert_equal doc.at_css("dialog")["id"], dialog["id"]
    field = dialog.at_css('textarea[aria-invalid="true"]')
    assert_equal "Enter the changes needed.", dialog.at_css("##{field['aria-describedby']}").text

    params = {"authenticity_token" => token, "decision[note]" => "Label the new section."}
    assert_equal [200, "Label the new section."], dispatch(:record_decision, session, form["action"], params)
    assert_raises(ActionController::InvalidAuthenticityToken) do
      dispatch(:record_decision, session, "/drawings/43/change_requests", params)
    end
  end

  private

  def dispatch(action, session, path, params = nil)
    env = Rack::MockRequest.env_for(path, method: params ? "POST" : "GET", params: params)
    request = ActionDispatch::TestRequest.create(env.merge("rack.session" => session))
    response = ActionDispatch::Response.new
    DecisionsController.new.dispatch(action, request, response)
    request.commit_csrf_token
    [response.status, response.body]
  end
end
