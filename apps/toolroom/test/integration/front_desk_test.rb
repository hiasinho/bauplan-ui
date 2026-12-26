require "test_helper"

class FrontDeskTest < ActionDispatch::IntegrationTest
  PASSWORD = "fictional-workbench-42"

  setup do
    @staff = Operator.create!(name: "Ari Finch", email: "ari@example.test", password: PASSWORD, manager: false)
    @manager = Operator.create!(name: "Lee Park", email: "lee@example.test", password: PASSWORD, manager: true)
    @member = Member.create!(name: "Jo Birch", email: "jo@example.test", phone: "555-0101")
    @tool = Tool.create!(code: "WD-101", name: "Block plane", category: "Woodworking")
  end

  test "the desk requires a valid session and sign-out ends access" do
    get root_path
    assert_redirected_to new_session_path
    follow_redirect!
    assert_response :success

    post session_path, params: { session: { email: @staff.email, password: "wrong" } }
    assert_response 422
    get members_path
    assert_redirected_to new_session_path

    sign_in
    get root_path
    assert_response :success
    delete session_path
    assert_response 303
    assert_no_difference("Loan.count") { check_out }
    assert_redirected_to new_session_path
  end

  test "staff can register and edit a member but cannot suspend or reactivate one" do
    sign_in
    contact = { name: "Sam Beech", email: "sam@example.test", phone: "555-0102" }
    assert_difference("Member.count") do
      post members_path, params: { member: contact.merge(suspended: "1") }
    end
    assert_response 303
    member = Member.find_by!(email: contact[:email])
    assert_not member.suspended?

    member.update!(suspended: true)
    patch member_path(member), params: { member: { phone: "555-0103", suspended: "0" } }
    assert_response 303
    assert_equal "555-0103", member.reload.phone
    assert member.suspended?
  end

  test "a manager can suspend and reactivate a member without open loans" do
    sign_in @manager
    patch member_path(@member), params: { member: { suspended: "1" } }
    assert_response 303
    assert @member.reload.suspended?
    get members_path(view: "suspended", q: "Birch")
    assert_select "a[href=?]", member_path(@member)

    patch member_path(@member), params: { member: { suspended: "0" } }
    assert_response 303
    assert_not @member.reload.suspended?
    get members_path(view: "suspended", q: "Birch")
    assert_response :success
    assert_select "a[href=?]", member_path(@member), count: 0
  end

  test "staff cannot manage tools or open and complete standalone repairs" do
    repair = Repair.create!(tool: @tool, operator: @manager, opened_on: Date.current, issue: "Loose blade")
    sign_in
    [ new_tool_path, edit_tool_path(@tool), new_repair_path ].each do |path|
      get path
      assert_response :forbidden
    end
    assert_no_difference("Tool.count") do
      post tools_path, params: { tool: { code: "WD-102", name: "Tenon saw", category: "Woodworking" } }
      assert_response :forbidden
    end
    patch tool_path(@tool), params: { tool: { name: "Renamed plane" } }
    assert_response :forbidden
    assert_equal "Block plane", @tool.reload.name

    assert_no_difference("Repair.count") do
      post repairs_path, params: { repair: { tool_id: @tool.id, issue: "Missing screw" } }
      assert_response :forbidden
    end
    patch complete_repair_path(repair), params: { repair: { resolution: "Tightened blade" } }
    assert_response :forbidden
    assert_nil repair.reload.completed_on
  end

  test "a tool search leads to checkout and a plain return ignores an inactive issue field" do
    sign_in
    get tools_path(q: "saw", status: "available")
    assert_response :success
    assert_select "a[href=?]", tool_path(@tool), count: 0
    get tools_path(q: "plane", status: "available")
    assert_response :success
    assert_select "a[href=?]", tool_path(@tool)
    get tool_path(@tool)
    assert_select "a[href=?]", new_loan_path(tool_id: @tool)
    get new_loan_path(tool_id: @tool)
    assert_select "select[name='loan[tool_id]'] option[selected][value=?]", @tool.id.to_s

    assert_difference("Loan.count") { check_out }
    assert_response 303
    loan = @tool.reload.current_loan
    assert_equal @member, loan.member
    assert_equal @staff, loan.operator
    assert_equal Date.current, loan.checked_out_on
    assert_equal Date.current + 7, loan.due_on
    assert_equal "on_loan", @tool.status

    get loan_path(loan)
    assert_select "a[href=?]", return_loan_path(loan)
    get return_loan_path(loan)
    assert_select "form[action=?]", close_loan_path(loan)
    assert_no_difference("Repair.count") do
      patch close_loan_path(loan), params: { loan: { return_note: "Clean", needs_repair: "0", issue: "Old draft" } }
    end
    assert_response 303
    assert_equal "Clean", loan.reload.return_note
    assert_equal Date.current, loan.returned_on
    assert_equal "available", @tool.reload.status
  end

  test "a damaged return requires an issue, keeps the note and opens one repair atomically" do
    sign_in
    check_out
    loan = @tool.reload.current_loan
    note = "Handle & grip <loose>"
    draft = { return_note: note, needs_repair: "1", issue: "" }
    assert_no_difference("Repair.count") do
      patch close_loan_path(loan), params: { loan: draft }
      assert_response 422
    end
    assert_select "textarea[name='loan[return_note]']", text: note
    assert_nil loan.reload.returned_on
    assert_equal "on_loan", @tool.reload.status

    issue = "Replace cracked handle"
    assert_difference("Repair.count") do
      patch close_loan_path(loan), params: { loan: draft.merge(issue: issue) }
      assert_response 303
    end
    assert_equal Date.current, loan.reload.returned_on
    assert_equal note, loan.return_note
    assert_equal "in_repair", @tool.reload.status
    repair = @tool.current_repair
    assert_equal issue, repair.issue
    assert_equal @staff, repair.operator
    assert_equal Date.current, repair.opened_on
    assert_no_difference("Repair.count") do
      patch close_loan_path(loan), params: { loan: draft.merge(issue: "Second submission") }
    end
    assert_equal issue, repair.reload.issue
    assert_no_difference("Loan.count") { check_out }
    assert_response 422
  end

  test "checkout rejects a past due date, a suspended member, a retired tool and a stale second checkout" do
    sign_in
    assert_no_difference("Loan.count") do
      check_out(due_on: Date.yesterday.iso8601)
      assert_response 422
      @member.update!(suspended: true)
      check_out
      assert_response 422
      @member.update!(suspended: false)
      @tool.update!(retired: true)
      check_out
      assert_response 422
    end
    @tool.update!(retired: false)
    assert_difference("Loan.count") do
      check_out
      assert_response 303
      check_out
      assert_response 422
    end
  end

  test "even a manager cannot suspend a borrower, retire a loaned tool or send it directly to repair" do
    sign_in @manager
    check_out
    assert_response 303
    patch member_path(@member), params: { member: { suspended: "1" } }
    assert_response 422
    assert_not @member.reload.suspended?
    patch tool_path(@tool), params: { tool: { retired: "1" } }
    assert_response 422
    assert_not @tool.reload.retired?
    assert_no_difference("Repair.count") do
      post repairs_path, params: { repair: { tool_id: @tool.id, issue: "Loose blade" } }
      assert_response 422
    end
    assert_equal "on_loan", @tool.reload.status
  end

  test "a manager can register a tool, service it and retire it only after completion" do
    sign_in @manager
    post tools_path, params: { tool: { code: "WD-102", name: "Tenon saw", category: "Woodworking" } }
    assert_response 303
    tool = Tool.find_by!(code: "WD-102")
    post repairs_path, params: { repair: { tool_id: tool.id, issue: "Dull teeth" } }
    assert_response 303
    repair = tool.reload.current_repair
    assert_equal @manager, repair.operator
    patch tool_path(tool), params: { tool: { retired: "1" } }
    assert_response 422
    assert_not tool.reload.retired?

    patch complete_repair_path(repair), params: { repair: { resolution: "" } }
    assert_response 422
    assert_nil repair.reload.completed_on
    patch complete_repair_path(repair), params: { repair: { resolution: "Sharpened teeth" } }
    assert_response 303
    assert_equal Date.current, repair.reload.completed_on
    assert_equal "Sharpened teeth", repair.resolution
    assert_equal "available", tool.reload.status
    patch tool_path(tool), params: { tool: { retired: "1" } }
    assert_response 303
    assert_equal "retired", tool.reload.status
  end

  test "overdue lists exclude loans due today and remove returns even when the due date is past" do
    sign_in
    check_out
    loan = @tool.reload.current_loan
    # The desk session expires overnight; the operator starts each shift signed out.
    travel_to loan.due_on.noon do
      sign_in
      get loans_path(view: "overdue")
      assert_response :success
      assert_select "a[href=?]", loan_path(loan), count: 0
    end
    travel_to loan.due_on.tomorrow.noon do
      sign_in
      get loans_path(view: "today")
      assert_select "a[href=?]", loan_path(loan), count: 0
      get loans_path(view: "overdue")
      assert_select "a[href=?]", loan_path(loan)
      patch close_loan_path(loan), params: { loan: { return_note: "Intact" } }
      assert_response 303
      get loans_path(view: "overdue")
      assert_select "a[href=?]", loan_path(loan), count: 0
      get loans_path(view: "returned")
      assert_select "a[href=?]", loan_path(loan)
    end
  end

  test "the desk links to today's pending returns, searchable by code until check-in" do
    sign_in
    check_out(due_on: Date.current)
    loan = @tool.reload.current_loan
    get root_path
    assert_select "a[href=?]", loans_path(view: "today"), text: "Due today (1)"
    get loans_path(view: "today")
    assert_select "a[aria-current=page]", text: "Due today (1)"
    assert_select "a[href=?]", return_loan_path(loan), text: "Return WD-101"
    get loans_path(view: "today", q: "WD-101")
    assert_select "a[href=?]", loan_path(loan)
    assert_select "input[name=view][value=today]"
    get loans_path(view: "today", q: "saw")
    assert_select "a[href=?]", loan_path(loan), count: 0

    patch close_loan_path(loan), params: { loan: { return_note: "Intact" } }
    assert_response 303
    get loans_path(view: "today")
    assert_select "a[href=?]", loan_path(loan), count: 0
    assert_select "a[aria-current=page]", text: "Due today (0)"
    get root_path
    assert_select "a[href=?]", loans_path(view: "today"), count: 0
  end

  test "the desk starts with the first missing record, not a dead checkout" do
    Tool.delete_all
    Member.delete_all
    sign_in(@manager)
    get root_path
    assert_select "a[href=?]", new_tool_path
    assert_select "a[href=?]", new_loan_path, count: 0
    Tool.create!(name: "Plane", code: "W-01", category: "Carpentry")
    get root_path
    assert_select "a[href=?]", new_member_path
    assert_select "a[href=?]", new_loan_path, count: 0
  end

  private

  def sign_in(operator = @staff)
    post session_path, params: { session: { email: operator.email, password: PASSWORD } }
    assert_response 303
  end

  def check_out(**changes)
    loan = { tool_id: @tool.id, member_id: @member.id, due_on: (Date.current + 7).iso8601 }
    post loans_path, params: { loan: loan.merge(changes) }
  end
end
