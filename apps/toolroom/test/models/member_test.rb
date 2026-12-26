require "test_helper"

class MemberTest < ActiveSupport::TestCase
  setup do
    @operator = Operator.create!(name: "Ari Finch", email: "ari@example.test", password: "workbench-42")
    @member = Member.create!(name: "Jo Birch", email: "Jo@Example.test")
    @tool = Tool.create!(code: "WD-101", name: "Block plane", category: "Woodworking")
  end

  test "name and a unique, well-formed email are required while phone and notes are optional" do
    assert_equal "jo@example.test", @member.email

    blank = Member.new(name: " ", email: "")
    assert_not blank.valid?
    assert_equal({name: ["can't be blank"], email: ["can't be blank"]}, blank.errors.to_hash)

    assert_not Member.new(name: "Twin", email: "JO@example.test").valid?
    typo = Member.new(name: "Sam Beech", email: "sam at example")
    assert_not typo.save
    assert_equal "sam at example", typo.email
  end

  test "long and marked-up notes are kept as typed" do
    notes = "  <b>Call & text</b>\n\n" + "ring the side bell " * 200
    @member.update!(notes: notes)
    assert_equal notes, @member.reload.notes
  end

  test "a borrower cannot be suspended until the loan is returned" do
    loan = Loan.create!(tool: @tool, member: @member, operator: @operator, checked_out_on: Date.current, due_on: Date.current + 7)

    assert_not @member.update(suspended: true, name: "Jo B.")
    assert_equal ["can't be set while this member has a tool on loan"], @member.errors[:suspended]
    assert_equal "Jo B.", @member.name
    assert_not Member.find(@member.id).suspended?
    assert Member.find(@member.id).update(phone: "555-0101")

    assert loan.check_in(note: "", operator: @operator)
    assert @member.save
    assert_not_includes Member.active, @member
    assert @member.update(phone: "555-0102")
    assert @member.update(suspended: false)
    assert_includes Member.active, @member
  end

  test "suspension ignores a query cached before another checkout" do
    ActiveRecord::Base.cache do
      Loan.open.exists?(member_id: @member.id)
      insert_loan_behind_the_cache
      assert_not @member.update(suspended: true)
    end
  end

  test "members and tools with history cannot be deleted" do
    loan = Loan.create!(tool: @tool, member: @member, operator: @operator, checked_out_on: Date.current, due_on: Date.current)
    loan.check_in(note: nil, operator: @operator)
    [@member, @tool, @operator].each do |record|
      assert_not record.reload.destroy
      assert record.class.exists?(record.id)
    end
  end

  private

  # A write from another connection does not clear this one's query cache.
  def insert_loan_behind_the_cache
    now = Time.current.to_fs(:db)
    today = Date.current.to_fs(:db)
    Loan.connection.raw_connection.execute(<<~SQL)
      INSERT INTO loans (tool_id, member_id, operator_id, checked_out_on, due_on, created_at, updated_at)
      VALUES (#{@tool.id}, #{@member.id}, #{@operator.id}, '#{today}', '#{today}', '#{now}', '#{now}')
    SQL
  end
end
