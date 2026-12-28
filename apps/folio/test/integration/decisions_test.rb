require "test_helper"

class DecisionsTest < ActionDispatch::IntegrationTest
  def decide(estimate, outcome, revision: estimate.revision, note: "")
    post estimate_decision_path(estimate), params: {decision: {outcome:, revision:, note:}}
  end

  test "approval locks the estimate and is recorded" do
    estimate = sent
    sign_in @odile
    get estimate_path(estimate)
    assert_page :success
    decide estimate, "approved", note: "Go ahead"
    follow_redirect!
    assert_page :success
    assert_select "body", /Approved and locked/
    assert_equal ["approved", @odile, "Go ahead"], estimate.reload.then { [_1.status, _1.events.last.user, _1.events.last.note] }
  end

  test "declining needs a note" do
    estimate = sent
    sign_in @odile
    decide estimate, "declined"
    assert_page :unprocessable_entity
    assert_equal "sent", estimate.reload.status
    decide estimate, "declined", note: "Use recycled stock"
    assert_equal "declined", estimate.reload.status
  end

  test "a second session cannot overturn a decision" do
    estimate = sent
    second = open_session
    second.post session_path, params: {user_id: @odile.id}
    sign_in @odile
    decide estimate, "approved"
    second.post estimate_decision_path(estimate), params: {decision: {outcome: "declined", revision: estimate.revision, note: "Too cheap"}}
    assert_equal 409, second.response.status
    assert_match "Your decline was not recorded", second.response.body
    assert_equal ["approved", 3], estimate.reload.then { [_1.status, _1.events.count] }
  end

  test "a decision about an older version is refused even though it is waiting again" do
    estimate = sent
    seen = estimate.revision
    estimate.recall!(by: @ines, revision: seen)
    sheet = Worksheet.start(@ines, estimate)
    sheet.keep!(payload(lines: [["Programme", "2500", "0.10"]]), edition: 0)
    sheet.file!(send_it: true, edition: 1)
    sign_in @odile
    decide estimate, "declined", revision: seen, note: "My careful note"
    assert_page :conflict
    assert_select "#refused", /current total is \$270\.63/
    assert_select "textarea", /My careful note/
    assert_equal "sent", estimate.reload.status
  end

  test "forged transitions are refused" do
    estimate = sent
    decide estimate, "approved"
    assert_redirected_to new_session_path
    sign_in @ines
    decide estimate, "approved"
    assert_page :forbidden
    sign_in @tomas
    post estimate_recall_path(estimate), params: {revision: estimate.revision}
    assert_page :forbidden

    sign_in @odile
    decide estimate, "draft"
    assert_page :conflict
    decide draft, "approved"
    assert_page :conflict
    post estimate_recall_path(estimate), params: {revision: estimate.revision}
    assert_page :forbidden
    assert_equal "sent", estimate.reload.status
  end

  test "the clerk can bring back a sent estimate but not an approved one" do
    estimate = sent
    sign_in @ines
    post estimate_recall_path(estimate), params: {revision: estimate.revision}
    assert_equal "draft", estimate.reload.status
    second = sent
    seen = second.revision
    second.decide!("approved", by: @odile, revision: seen)
    post estimate_recall_path(second), params: {revision: seen}
    assert_page :conflict
    assert_equal "approved", second.reload.status
  end

  test "requests without a CSRF token are rejected" do
    ActionController::Base.allow_forgery_protection = true
    post session_path, params: {user_id: @odile.id}
    assert_response :unprocessable_entity
  ensure
    ActionController::Base.allow_forgery_protection = false
  end
end
