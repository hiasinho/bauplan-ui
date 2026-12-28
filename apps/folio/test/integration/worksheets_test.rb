require "test_helper"

class WorksheetsTest < ActionDispatch::IntegrationTest
  setup { sign_in @ines }

  def open_new
    post worksheets_path
    follow_redirect!
    assert_page :success
    @ines.worksheets.in_progress.last
  end

  def press(sheet, step, edition: sheet.reload.edition, **fields)
    patch worksheet_path(sheet), params: form_params(**fields).merge(step:, edition:)
  end

  def autosave(sheet, edition:, **fields)
    patch worksheet_path(sheet, format: :json), params: form_params(**fields).merge(edition:)
  end

  def file(sheet, step, edition: sheet.reload.edition) = post(file_worksheet_path(sheet), params: {step:, edition:})

  test "prepare, review, go back, change and send" do
    sheet = open_new
    press sheet, "review", lines: [["Programme", "2500", "0.085"], ["", "", ""]]
    assert_redirected_to worksheet_path(sheet)
    follow_redirect!
    assert_page :success
    assert_select "section[aria-label='Estimate New estimate']", /\$212\.50/
    assert_equal 0, Estimate.count

    get edit_worksheet_path(sheet)
    assert_page :success
    assert_select "[name='estimate[lines_attributes][0][unit_price]'][value='0.085']"

    press sheet, "review", lines: [["Programme", "3000", "0.085"], ["Proof", "1", "24.50"]]
    file sheet, "send"
    estimate = Estimate.last
    assert_redirected_to estimate_path(estimate)
    assert_equal ["sent", 25_500 + 2_450], [estimate.status, estimate.subtotal_cents]
    assert_equal %w[created sent], estimate.events.map(&:action)
    follow_redirect!
    assert_page :success

    get edit_worksheet_path(sheet)
    assert_redirected_to estimate_path(estimate)
  end

  test "lines are added and removed without losing anything typed" do
    sheet = open_new
    press sheet, "add", title: "", lines: [["One", "abc", "1"], ["Two", "2", "2"]]
    follow_redirect!
    assert_page :success
    assert_select "[name='estimate[lines_attributes][0][quantity]'][value=abc]"
    assert_select "#estimate_lines_attributes_2_description[autofocus]"
    press sheet, "remove-0", lines: [["One", "abc", "1"], ["Two", "2", "2"], ["Three", "3", "3"]]
    assert_equal %w[Two Three], sheet.reload.rows.map { _1["description"] }
    press sheet, "remove-0", lines: [["Three", "3", "3"]]
    follow_redirect!
    assert_page :success
    assert_empty sheet.reload.rows
  end

  test "problems are listed, linked and nothing is saved" do
    sheet = open_new
    press sheet, "review", title: "", client_id: "", valid_until: "", tax_rate: "abc", lines: [["", "0,085", "1"]]
    assert_page :unprocessable_entity
    assert_select "[role=alert] a[href='#estimate_lines_attributes_0_quantity']"
    assert_select "[role=alert] a", 6
    assert_select "[name='estimate[lines_attributes][0][quantity]'][value='0,085']"
    press sheet, "save", valid_until: "", lines: []
    assert_equal ["draft", 0], Estimate.last.then { [_1.status, _1.total_cents] }
    get worksheet_path(open_new)
    assert_response :redirect
  end

  test "review needs an item and the review page cannot be skipped into sending" do
    sheet = open_new
    press sheet, "review", lines: [["", "", ""]]
    assert_page :unprocessable_entity
    file sheet, "send"
    assert_page :unprocessable_entity
    assert_equal 0, Estimate.count
  end

  test "background saving returns server totals and the next edition" do
    sheet = open_new
    autosave sheet, edition: 0
    assert_equal ["$230.03", 1], response.parsed_body.then { [_1.dig("texts", "estimate_total"), _1["edition"]] }
    autosave sheet, edition: 0
    assert_response :success, "the same text again, after a lost answer, is not a conflict"
    assert_equal 1, sheet.reload.edition
    autosave sheet, edition: 0, title: "Other tab"
    assert_response :conflict
    autosave sheet, edition: nil, title: "No edition"
    assert_response :conflict
    assert_equal ["Autumn programme", 1], sheet.reload.then { [_1.payload["title"], _1.edition] }
  end

  test "only the exact version that was reviewed can be filed" do
    sheet = open_new
    press sheet, "review"
    reviewed = sheet.reload.edition
    autosave sheet, edition: reviewed, lines: [["Programme", "2500", "0.01"]]
    %w[send save].each do |step|
      file sheet, step, edition: reviewed
      assert_page :conflict
      assert_select "#refused", /Nothing was saved or sent/
      assert_select "section", /\$25\.00/
    end
    file sheet, "send", edition: nil
    assert_response :conflict
    assert_equal [0, nil], [Estimate.count, sheet.reload.closed_at]
    file sheet, "send", edition: css_select("form input[name=edition]").first["value"]
    assert_equal ["sent", 2_500], Estimate.sole.then { [_1.status, _1.subtotal_cents] }
  end

  test "the reviewed version is checked under the lock, not only before it" do
    sheet = open_new
    press sheet, "review"
    stale = Worksheet.find(sheet.id)
    sheet.reload.keep!(payload(title: "Newer"), edition: 1)
    assert_equal 1, stale.edition
    assert_raises(Worksheet::Moved) { stale.file!(send_it: true, edition: 1) }
    assert_raises(Worksheet::Moved) { Worksheet.find(sheet.id).keep!(payload(title: "Older"), edition: 1) }
    assert_raises(Worksheet::Moved) { stale.discard!(edition: 1) }
    assert_equal [0, "Newer"], [Estimate.count, sheet.reload.payload["title"]]
  end

  test "buttons from an editor that fell behind write nothing and return the typed text" do
    sheet = open_new
    autosave sheet, edition: 0, title: "Tab A"
    %w[save review add remove-0 totals].each do |step|
      press sheet, step, edition: 0, title: "Tab B"
      assert_page :conflict
      assert_select "#refused", /changed in another tab/
      assert_select "[name='estimate[title]'][value='Tab B']"
      assert_equal [1, "Tab A", 1], sheet.reload.then { [_1.edition, _1.payload["title"], _1.rows.size] }
    end
    assert_equal 0, Estimate.count

    replace = css_select("button[value^=replace-]").first["value"]
    autosave sheet, edition: 1, title: "Tab A again"
    press sheet, replace, edition: 0, title: "Tab B"
    assert_page :conflict
    press sheet, css_select("button[value^=replace-]").first["value"], edition: 0, title: "Tab B"
    assert_redirected_to edit_worksheet_path(sheet)
    assert_equal "Tab B", sheet.reload.payload["title"]
  end

  test "a finished worksheet refuses writes and returns the typed text" do
    sheet = open_new
    press sheet, "save"
    autosave sheet, edition: 1, title: "Late"
    assert_response :gone
    press sheet, "save", edition: 1, title: "Late"
    assert_page :gone
    assert_select "[name='estimate[title]'][value=Late]"
    assert_equal ["Autumn programme"], Estimate.pluck(:title)
  end

  test "discarding needs the current edition" do
    sheet = open_new
    autosave sheet, edition: 0
    delete worksheet_path(sheet), params: {edition: 0}
    assert_page :conflict
    assert_nil sheet.reload.closed_at
    delete worksheet_path(sheet), params: {edition: 1}
    assert sheet.reload.closed_at
  end

  test "totals and status in the request are ignored" do
    sheet = open_new
    forged = form_params
    forged[:estimate].merge!("total_cents" => "1", "status" => "approved", "clerk_id" => @tomas.id, "number" => "7")
    patch worksheet_path(sheet), params: forged.merge(step: "save", edition: sheet.edition)
    assert_equal ["draft", 23_003, @ines], Estimate.last.then { [_1.status, _1.total_cents, _1.clerk] }
  end

  test "a worksheet that fell behind is refused and kept" do
    estimate = draft
    post estimate_worksheet_path(estimate)
    sheet = @ines.worksheets.in_progress.sole
    press sheet, "review", title: "My version"
    estimate.reload.update!(title: "Changed elsewhere")
    get worksheet_path(sheet)
    assert_page :success
    assert_select "#refused", /has changed/
    file sheet, "send"
    assert_page :conflict
    assert_select "#refused", /Nothing was saved/
    assert_equal ["Changed elsewhere", "draft"], estimate.reload.then { [_1.title, _1.status] }
    assert_equal "My version", sheet.reload.payload["title"]
  end

  test "only the owner, and only a clerk, can prepare" do
    theirs = draft(clerk: @tomas)
    post estimate_worksheet_path(theirs)
    assert_page :forbidden
    sheet = Worksheet.start(@tomas, theirs)
    get edit_worksheet_path(sheet)
    assert_response :not_found
    press sheet, "save", title: "Hijacked"
    assert_response :not_found

    sign_in @odile
    post worksheets_path
    assert_response :forbidden
    assert_equal "Autumn programme", theirs.reload.title
  end

  test "sent and approved estimates cannot be opened for editing" do
    estimate = sent
    post estimate_worksheet_path(estimate)
    assert_page :conflict
    estimate.decide!("approved", by: @odile, revision: estimate.revision)
    post estimate_worksheet_path(estimate)
    assert_page :conflict
    assert_empty Worksheet.in_progress
  end
end
