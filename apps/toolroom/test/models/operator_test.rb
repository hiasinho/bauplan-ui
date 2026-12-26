require "test_helper"

class OperatorTest < ActiveSupport::TestCase
  test "email is normalized for storage, lookup and uniqueness" do
    operator = Operator.create!(name: "Ari Finch", email: "  Ari@Example.test ", password: "workbench-42")
    assert_equal "ari@example.test", operator.email
    assert_equal operator, Operator.find_by(email: "ARI@example.test ")

    twin = Operator.new(name: "Other", email: "ARI@EXAMPLE.TEST", password: "workbench-42")
    assert_not twin.save
    assert twin.errors.of_kind?(:email, :taken)
  end

  test "passwords need ten characters and are only required when set" do
    operator = Operator.new(name: "Ari Finch", email: "ari@example.test", password: "ninechars")
    assert_not operator.valid?
    assert operator.errors.of_kind?(:password, :too_short)

    operator.password = "tenletters"
    assert operator.save
    assert_not operator.manager?
    assert operator.authenticate("tenletters")
    assert_not operator.authenticate("wrong-password")
    assert Operator.find(operator.id).update(name: "Ari F.")
  end

  test "name, email and password are required, once each" do
    operator = Operator.new
    assert_not operator.valid?
    assert_equal %i[email name password], operator.errors.attribute_names.sort
    assert_equal ["can't be blank"], operator.errors[:email]
  end
end
