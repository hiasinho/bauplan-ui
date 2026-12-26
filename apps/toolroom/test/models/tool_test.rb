require "test_helper"

class ToolTest < ActiveSupport::TestCase
  setup do
    @operator = Operator.create!(name: "Ari Finch", email: "ari@example.test", password: "workbench-42")
    @member = Member.create!(name: "Jo Birch", email: "jo@example.test")
    @tool = Tool.create!(code: "WD-101", name: "Block plane", category: "Woodworking")
  end

  test "code, name and category are required and codes are unique whatever their case" do
    blank = Tool.new
    assert_not blank.valid?
    assert_equal %i[category code name], blank.errors.attribute_names.sort

    twin = Tool.new(code: " wd-101 ", name: "Copy", category: "Woodworking")
    assert_not twin.save
    assert twin.errors.of_kind?(:code, :taken)
    assert_equal "Copy", twin.name
    assert_raises(ActiveRecord::RecordNotUnique) { twin.save(validate: false) }
  end

  test "status and scopes follow a tool from the shelf through loan, repair and retirement" do
    idle = Tool.create!(code: "GD-7", name: "Long-reach pruner", category: "Garden")
    assert_status "available"
    assert_nil @tool.current_loan
    assert_nil @tool.current_repair

    loan = lend
    assert_status "on_loan"
    assert_equal loan, @tool.current_loan

    assert loan.check_in(note: "Chipped", issue: "Blade chipped", operator: @operator)
    assert_status "in_repair"
    assert_nil @tool.current_loan
    assert_equal "Blade chipped", @tool.current_repair.issue

    assert @tool.current_repair.complete(resolution: "Ground a new edge")
    assert_status "available"
    assert @tool.update(retired: true)
    assert_status "retired"
    assert_equal [idle], Tool.available.to_a
  end

  test "with_status treats blank as unfiltered and unknown as no match" do
    assert_equal [@tool], Tool.with_status(nil).to_a
    assert_equal [@tool], Tool.with_status("").to_a
    assert_empty Tool.with_status("lost")
  end

  test "current loan and repair can be preloaded for lists" do
    loan = lend
    tool = Tool.includes(:current_repair, current_loan: :member).find(@tool.id)
    assert_no_queries do
      assert_equal "on_loan", tool.status
      assert_equal loan.member, tool.current_loan.member
      assert_nil tool.current_repair
    end
  end

  test "a tool on loan or in repair cannot be retired but can be edited" do
    loan = lend
    assert_not @tool.update(retired: true)
    assert_equal ["can't be set while this tool is on loan"], @tool.errors[:retired]
    assert_status "on_loan"
    assert @tool.update(notes: "Has a new iron")

    loan.check_in(note: nil, issue: "Loose tote", operator: @operator)
    assert_not @tool.update(retired: true)
    assert_equal ["can't be set while this tool is in repair"], @tool.errors[:retired]
    assert_status "in_repair"
  end

  private

  def lend
    Loan.create!(tool: @tool, member: @member, operator: @operator, checked_out_on: Date.current, due_on: Date.current + 7)
  end

  def assert_status(expected)
    assert_equal expected, @tool.reload.status
    %w[available on_loan in_repair retired].each do |status|
      assert_equal status == expected, Tool.with_status(status).exists?(@tool.id), "with_status(#{status})"
    end
    assert_equal expected == "available", Tool.available.exists?(@tool.id)
  end
end
