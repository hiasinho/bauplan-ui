require "test_helper"

class BookingTest < ActionDispatch::IntegrationTest
  test "date and time filters are shareable and have an empty state" do
    second = Screening.create!(film: "fig", starts_at: 2.days.from_now.change(hour: 19), price: 12)
    get root_path
    clean_response
    assert_select "a[href=?]", screening_path(@show)
    assert_select "a[href=?]", screening_path(second), count: 0

    get root_path(day: second.starts_at.to_date, period: "early")
    assert_includes response.body, "No films in this time window"
    get root_path(day: second.starts_at.to_date, period: "late")
    assert_select "a[href=?]", screening_path(second), text: /\$12/
    assert_select "a[href=?]", screening_path(@show), count: 0
  end

  test "csrf and server validation, no bogus bookings" do
    post screening_bookings_path(@show), params: { booking: @details }
    assert_response :unprocessable_content

    get screening_path(@show)
    post screening_bookings_path(@show), params: { authenticity_token: token,
      booking: { name: "   ", email: "invalid@", seats: %w[B1 B2] } }
    assert_response :unprocessable_content
    clean_response
    assert_select "input[name=?][value=?]", "booking[email]", "invalid@"
    assert_select "input[checked]", count: 2
    assert_includes response.body, "needs a full address"

    [[], %w[A1 A1], %w[A1 B2 C3 C4 D5], %w[Z9]].each do |seats|
      post screening_bookings_path(@show), params: { authenticity_token: token, booking: @details.merge(seats: seats) }
      assert_response :unprocessable_content
      clean_response
    end
    assert_empty Booking.all
    assert_empty Admission.all
  end

  test "review requires confirmation, server prices and locks the reviewed revision" do
    draft = review(@details.merge(price: 0, reserved_at: Time.current, owner: "bogus", screening_id: 0))
    assert_nil draft.reserved_at
    assert_equal 16, draft.total
    assert_equal @show, draft.screening
    refute_equal "bogus", draft.owner
    assert_empty @show.occupied

    get edit_booking_path(draft)
    assert_select "input[name=?][value=?]", "booking[lock_version]", "0"
    patch booking_path(draft), params: { authenticity_token: token, booking: @details.merge(seats: ["B2"], lock_version: 0) }
    assert_response :see_other
    follow_redirect!
    assert_includes response.body, "Reserve for $8"
    reserve(draft, 0)
    assert_response :see_other
    follow_redirect!
    assert_includes response.body, "changed in another tab"
    assert_empty @show.admissions.reload
    reserve(draft.reload)
    assert_response :see_other
    follow_redirect!
    clean_response
    assert_equal %w[B2], @show.admissions.reload.pluck(:seat)
    reserve(draft, 1)
    assert_response :see_other
    assert_equal 1, Admission.count
  end

  test "a second visitor takes one seat; no partial tickets and details survive correction" do
    draft = review
    second = open_session
    second.get screening_path(@show)
    second.post screening_bookings_path(@show), params: { authenticity_token: second.token,
      booking: { name: "Kai Glass", email: "kai@example.org", seats: ["A2"] } }
    second.follow_redirect!
    winner = Booking.find(second.request.path_parameters[:id])
    second.reserve(winner)
    second.assert_response :see_other

    reserve(draft)
    assert_response :conflict
    clean_response
    assert_includes response.body, "Just taken: A2"
    assert_select "input[disabled][value='A2']"
    assert_select "input[checked][value='A1']"
    assert_select "input[value='rosa@example.org']"
    assert_select "input[value='Rosa Fox']"
    refute_includes response.body, "kai@example.org"
    assert_nil draft.reload.reserved_at
    assert_equal %w[A2], Admission.pluck(:seat)

    patch booking_path(draft), params: { authenticity_token: token,
      booking: @details.merge(seats: %w[A1 A3], lock_version: draft.lock_version) }
    assert_response :see_other
    follow_redirect!
    reserve(draft.reload)
    assert_response :see_other
    assert_equal %w[A1 A3], draft.admissions.order(:seat).pluck(:seat)
    assert_equal %w[A2], winner.admissions.pluck(:seat)
  end

  test "foreign session cannot even read, edit, confirm or cancel by id" do
    draft = review
    other = open_session
    other.get bookings_path
    other_token = other.token
    actions = [[:get, booking_path(draft)], [:get, edit_booking_path(draft)],
               [:patch, booking_path(draft)], [:post, reserve_booking_path(draft)],
               [:get, cancel_booking_path(draft)], [:delete, booking_path(draft)]]
    2.times do |round|
      actions.each do |method, path|
        other.public_send(method, path, params: { authenticity_token: other_token })
        other.assert_response :not_found
        refute_includes other.response.body, "rosa@example.org"
      end
      reserve(draft) if round.zero?
    end
    assert_equal 2, draft.admissions.count
    follow_redirect!
    get bookings_path
    clean_response
    assert_select "a[href=?]", booking_path(draft), minimum: 1
    other.get bookings_path
    other.assert_select "a[href=?]", booking_path(draft), count: 0
    get cancel_booking_path(draft)
    clean_response
    delete booking_path(draft), params: { authenticity_token: token }
    assert_response :see_other
    assert_empty Booking.all
    assert_empty Admission.all
  end

  test "a film cannot be booked after showtime" do
    draft = review
    travel_to @show.starts_at + 1.minute
    reserve(draft)
    assert_response :conflict
    assert_includes response.body, "film has started"
    assert_empty Admission.all
  end

  test "if even the last seat goes, continue at the next showing with private details" do
    draft = review
    later = Screening.create!(film: "tide", starts_at: 2.days.from_now, price: 12)
    Auditorium::SEATS.each_slice(4) do |seats|
      @show.bookings.create!(@details.merge(owner: "seed", seats: seats)).reserve!
    end
    reserve(draft)
    assert_response :conflict
    clean_response
    path = screening_path(later, from: draft.id)
    assert_select "a[href=?]", path, text: "Choose new seats"
    get path
    assert_select "input[value='rosa@example.org']"
    assert_select "input[checked]", count: 0
    assert_includes response.body, "$12 each"
    other = open_session
    other.get path
    other.assert_response :not_found
  end

  test "sold out shows have no booking form" do
    Auditorium::SEATS.each_slice(4) do |seats|
      @show.bookings.create!(@details.merge(owner: "seed", seats: seats)).reserve!
    end
    get root_path
    clean_response
    assert_includes response.body, "Full"
    get screening_path(@show)
    assert_includes response.body, "All seats have been taken"
    assert_select "input[type=checkbox]", count: 0
  end
end
