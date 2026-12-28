require "test_helper"

class RelayFlowTest < ActionDispatch::IntegrationTest
  setup do
    load Rails.root.join("db/seeds.rb")
    @nina = Staffer.find_by!(slug: "nina")
    @omar = Staffer.find_by!(slug: "omar")
    @jules = Staffer.find_by!(slug: "jules")
    @shift = Shift.find_by!(slug: "tuesday-market")
    @lunch = Shift.find_by!(slug: "thursday-open").open_offer
    @overlap = Shift.find_by!(slug: "wednesday-open").open_offer
  end

  test "anonymous requests require a profile and CSRF is enabled" do
    get root_path
    assert_redirected_to new_session_path
    post claim_offer_path(@lunch)
    assert_response 422
    post session_path, params: { staffer: "nina" }
    assert_response 422
    assert_equal @jules, @lunch.shift.reload.staffer
  end

  test "staff profiles show their own rota and rendered pages lint" do
    choose(@nina)
    assert_includes response.body, "After the Market"
    assert_includes response.body, "River Static"
    assert_not_includes response.body, "Lunch on the Dial"
    lint_page
    get on_air_path
    assert_includes response.body, "On air now"
    lint_page
    get on_air_path(date: "2027-01-05")
    assert_includes response.body, "Nothing scheduled"
    get offers_path
    assert_includes response.body, "Open requests"
    lint_page
    get new_shift_offer_path(@shift)
    assert_select "textarea[name='offer[note]']"
    lint_page

    choose(@omar)
    assert_not_includes response.body, "After the Market"
    assert_includes response.body, "Midnight Library"
    get new_shift_offer_path(@shift)
    assert_response :not_found
  end

  test "invalid notes remain in the editor and no offer is written" do
    choose(@nina)
    get new_shift_offer_path(@shift)
    note = "A" * 501
    assert_no_difference "Offer.count" do
      submit shift_offer_path(@shift), offer: { note: note }
    end
    assert_response 422
    assert_select "textarea", text: note
    assert_includes response.body, "500 characters or fewer"
    assert_equal @nina, @shift.reload.staffer
    lint_page
  end

  test "posting, withholding and withdrawing never reassign the shift" do
    choose(@nina)
    assert_difference "Offer.count", 1 do
      submit shift_offer_path(@shift), offer: { note: "The clean copy is in Studio A.", offered_by_id: @omar.id, status: "claimed" }
    end
    assert_response :see_other
    offer = @shift.open_offer
    assert_equal @nina, offer.offered_by
    assert_equal "open", offer.status
    follow_redirect!
    assert_includes response.body, "The clean copy is in Studio A."
    lint_page
    submit shift_offer_path(@shift), offer: { note: "Keep this second draft, not the live note." }
    assert_response :conflict
    assert_select "textarea", text: "Keep this second draft, not the live note."
    assert_equal "The clean copy is in Studio A.", offer.reload.note
    submit claim_offer_path(offer)
    assert_response :forbidden
    assert_equal @nina, @shift.reload.staffer

    choose(@omar)
    submit withdraw_offer_path(offer)
    assert_response :not_found
    submit shift_offer_path(@shift), offer: { note: "Not my shift." }
    assert_response :not_found
    assert_predicate offer.reload, :open?

    choose(@nina)
    submit withdraw_offer_path(offer)
    assert_response :see_other
    assert_equal "withdrawn", offer.reload.status
    assert_equal @nina, @shift.reload.staffer
    choose(@omar)
    get offer_path(offer)
    assert_response :not_found

    choose(@nina)
    submit shift_offer_path(@shift), offer: { note: "The monitor has been fixed." }
    assert_response :see_other
    later = @shift.reload.open_offer
    refute_equal offer.id, later.id
    follow_redirect!
    submit withdraw_offer_path(offer)
    assert_response :conflict
    assert_predicate later.reload, :open?
  end

  test "overlap is rejected, adjacent shifts are fine, and stale claim changes nothing" do
    choose(@nina)
    get offer_path(@overlap)
    assert_includes response.body, "Youth Radio Soundcheck"
    assert_select "button", text: "Claim this shift", count: 0
    submit claim_offer_path(@overlap)
    assert_response :conflict
    assert_includes response.body, "overlaps"
    assert_equal @omar, @overlap.shift.reload.staffer
    assert_predicate @overlap.reload, :open?

    submit claim_offer_path(@lunch)
    assert_response :see_other
    follow_redirect!
    assert_includes response.body, "Shift claimed"
    assert_equal @nina, @lunch.shift.reload.staffer
    assert_equal @nina, @lunch.reload.claimed_by
    get root_path
    assert_includes response.body, "Lunch on the Dial"
    assert_includes response.body, "The Quiet Hour"

    choose(@omar)
    submit claim_offer_path(@lunch)
    assert_response :conflict
    assert_equal @nina, @lunch.shift.reload.staffer
    get offer_path(@lunch)
    assert_response :not_found
  end

  test "handover history distinguishes both claimants from the current host" do
    shift = Shift.find_by!(slug: "friday-open")
    first = shift.open_offer
    choose(@nina)
    get offer_path(first)
    submit claim_offer_path(first)
    assert_response :see_other
    follow_redirect!
    assert_includes response.body, "Nina Santos is on the rota"

    get new_shift_offer_path(shift)
    assert_response :success
    submit shift_offer_path(shift), offer: { note: "The second handover is on the green clipboard." }
    assert_response :see_other
    second = shift.reload.open_offer

    choose(@jules)
    get offer_path(second)
    submit claim_offer_path(second)
    assert_response :see_other
    follow_redirect!
    assert_includes response.body, "Jules Park is on the rota"
    assert_equal @jules, shift.reload.staffer
    assert_equal @nina, first.reload.claimed_by
    assert_equal @jules, second.reload.claimed_by

    choose(@omar)
    get offers_path
    assert_select "main a[href='#{offer_path(first)}']", text: "Midnight Library"
    assert_select "main a[href='#{offer_path(second)}']", count: 0
    assert_select "main", text: /Claimed by Nina Santos/
    assert_select "main", text: /Now hosted by Nina Santos/, count: 0
    lint_page
    get offer_path(first)
    assert_response :success
    assert_select "main", text: /This request was claimed by Nina Santos/
    assert_select "main", text: /Jules Park is on the rota/
    assert_select "main", text: /Nina Santos is on the rota/, count: 0
    assert_select "main", text: /Poems are filed by running order/
    lint_page
    get offer_path(second)
    assert_response :not_found

    choose(@nina)
    assert_select "main a[href='#{shift_path(shift)}']", count: 0
    get offer_path(first)
    assert_response :success
    assert_select "main a[href='#{shift_path(shift)}']", text: "View shift"
    assert_select "main button", text: /Claim this shift|Withdraw cover request/, count: 0
    get shift_path(shift)
    assert_select "main", text: /Jules Park/
    assert_select "main a", text: /Ask for cover|Manage cover request/, count: 0
    assert_no_difference "Offer.count" do
      submit shift_offer_path(shift), offer: { note: "This shift is no longer mine." }
    end
    assert_response :not_found
    get new_shift_offer_path(shift)
    assert_response :not_found
    assert_equal @jules, shift.reload.staffer

    choose(@jules)
    get shift_path(shift)
    assert_select "main a[href='#{new_shift_offer_path(shift)}']", text: "Ask for cover"
    assert_select "main a[href='#{offer_path(second)}']", text: "Read handover from Nina Santos"
  end

  test "past shifts cannot be offered even by their owner" do
    choose(@nina)
    first_light = Shift.find_by!(slug: "tuesday-dawn")
    submit shift_offer_path(first_light), offer: { note: "Too late." }
    assert_response :conflict
    assert_empty first_light.offers
  end

  private

  def choose(staffer)
    get new_session_path
    submit session_path, staffer: staffer.slug
    assert_response :see_other
    follow_redirect!
    assert_response :success
  end

  def submit(path, **params)
    token = Nokogiri::HTML(response.body).at_css('meta[name="csrf-token"]')["content"]
    post path, params: params.merge(authenticity_token: token)
  end

  def lint_page
    result = BauplanUI.lint_html(response.body, document: true)
    assert_empty result, result.inspect
  end
end
